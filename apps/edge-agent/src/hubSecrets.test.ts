import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { pbkdf2Sync } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { hubPaths, initHub, loadLocalSecrets, mosquittoHash, MOSQUITTO_ACL, writeEsphomeSecrets } from './hubSecrets';

let edgeDir: string;
const logs: string[] = [];
const log = (m: string) => logs.push(m);
beforeEach(async () => {
  edgeDir = await mkdtemp(path.join(os.tmpdir(), 'edge-init-'));
  logs.length = 0;
});
afterEach(() => rm(edgeDir, { recursive: true, force: true }));

const mode = async (f: string) => (await stat(f)).mode & 0o777;
const read = (rel: string) => readFile(path.join(edgeDir, rel), 'utf8');

describe('mosquitto password hashes', () => {
  it('match the PBKDF2-SHA512 format mosquitto_passwd writes', () => {
    const salt = Buffer.from('0123456789ab');
    const entry = mosquittoHash('s3cret', salt, 101);
    const [, kind, iterations, saltB64, hashB64] = entry.split('$');
    assert.equal(kind, '7');
    assert.equal(iterations, '101');
    assert.equal(Buffer.from(saltB64, 'base64').toString(), '0123456789ab');
    assert.deepEqual(Buffer.from(hashB64, 'base64'), pbkdf2Sync('s3cret', salt, 101, 64, 'sha512'));
    assert.notEqual(mosquittoHash('s3cret'), mosquittoHash('s3cret'), 'random salt');
  });
});

describe('edge-init', () => {
  const env = { HUB_LAN_IP: '192.168.1.20', IOT_WIFI_SSID: 'ShopIoT', IOT_WIFI_PASSWORD: 'wifi-pass-1' };

  it('creates logins, certificates, broker config and node secrets — all local', async () => {
    const { missing, certificate } = await initHub(edgeDir, env, log);
    assert.deepEqual(missing, []);
    assert.equal(certificate.renewed, true);
    const p = hubPaths(edgeDir);
    const secrets = (await loadLocalSecrets(edgeDir))!;

    assert.equal(await mode(p.secretsDir), 0o700);
    assert.equal(await mode(p.local), 0o600);
    assert.equal(await mode(p.caKey), 0o600);
    assert.equal(await mode(p.serverKey), 0o600);
    assert.equal(await mode(p.esphomeSecrets), 0o600);

    // Broker: hashes only, no plaintext passwords.
    const passwd = await read('mosquitto/config/passwd');
    assert.deepEqual(passwd.trim().split('\n').map((l) => l.split(':')[0]), ['edge-agent', 'homeassistant', 'xiao']);
    for (const pw of Object.values(secrets.mqtt)) assert.ok(!passwd.includes(pw));
    assert.match(await read('mosquitto/config/mosquitto.conf'), /allow_anonymous false/);
    assert.equal(await read('mosquitto/config/acl'), MOSQUITTO_ACL);

    // Certificate: signed by the hub CA, valid for the LAN IP.
    const text = execFileSync('openssl', ['x509', '-in', p.serverCert, '-noout', '-text'], { encoding: 'utf8' });
    assert.match(text, /DNS:mosquitto, DNS:localhost, IP Address:127\.0\.0\.1, IP Address:192\.168\.1\.20/);
    execFileSync('openssl', ['verify', '-CAfile', p.caCert, p.serverCert]);

    // Node secrets: login, CA as a block, Wi-Fi from .env.
    const yaml = await read('esphome/secrets.yaml');
    assert.match(yaml, new RegExp(`^mqtt_node_password: "${secrets.mqtt.xiao}"$`, 'm'));
    assert.match(yaml, new RegExp(`^ota_password: "${secrets.esphome.otaPassword}"$`, 'm'));
    assert.match(yaml, /^mqtt_ca_cert: \|\n {2}-----BEGIN CERTIFICATE-----\n/m);
    assert.match(yaml, /^iot_wifi_ssid: "ShopIoT"$/m);
    assert.ok(!yaml.includes(secrets.mqtt['edge-agent']), 'only the node login goes to the nodes');

    // Dashboard logins for the containers.
    assert.equal(await read('secrets/services/esphome-dashboard.password'), secrets.dashboards.esphome);
    assert.equal(await read('secrets/services/grafana-admin.password'), secrets.dashboards.grafana);
  });

  it('is idempotent: same secrets and CA; the broker certificate follows the hub IP', async () => {
    await initHub(edgeDir, env, log);
    const first = await loadLocalSecrets(edgeDir);
    const ca = await read('mosquitto/config/certs/ca.crt');
    const cert = await read('mosquitto/config/certs/server.crt');

    const again = await initHub(edgeDir, env, log);
    assert.equal(again.certificate.renewed, false);
    assert.deepEqual(await loadLocalSecrets(edgeDir), first);
    assert.equal(await read('mosquitto/config/certs/server.crt'), cert);

    const moved = await initHub(edgeDir, { ...env, HUB_LAN_IP: '10.0.0.5' }, log);
    assert.equal(moved.certificate.renewed, true);
    assert.equal(await read('mosquitto/config/certs/ca.crt'), ca, 'CA kept, so nodes need no reflash');
    assert.match(execFileSync('openssl', ['x509', '-in', hubPaths(edgeDir).serverCert, '-noout', '-ext', 'subjectAltName'], { encoding: 'utf8' }), /10\.0\.0\.5/);
  });

  it('keeps edits and an existing API key, and says what is missing', async () => {
    await mkdir(path.join(edgeDir, 'esphome'), { recursive: true });
    await writeFile(path.join(edgeDir, 'esphome/secrets.yaml'), [
      '# my notes',
      'esphome_api_key: "existing-key="',
      'iot_wifi_password: "set-by-hand"',
      'my_extra: "keep me"',
      'mqtt_ca_cert: |',
      '  stale',
      '  lines',
      '',
    ].join('\n'));
    const { missing } = await initHub(edgeDir, { HUB_LAN_IP: '' }, log);
    assert.deepEqual(missing, ['iot_wifi_ssid', 'macmini_mqtt_ip']);
    assert.match(logs.join('\n'), /HUB_LAN_IP is not set/);
    const yaml = await read('esphome/secrets.yaml');
    assert.match(yaml, /^# my notes$/m);
    assert.match(yaml, /^esphome_api_key: "existing-key="$/m, 'nodes flashed earlier keep working');
    assert.match(yaml, /^iot_wifi_password: "set-by-hand"$/m);
    assert.match(yaml, /^my_extra: "keep me"$/m);
    assert.ok(!yaml.includes('stale'), 'CA block replaced');
    assert.equal(yaml.match(/^mqtt_ca_cert:/gm)!.length, 1);
    assert.equal((await loadLocalSecrets(edgeDir))!.esphome.apiKey, 'existing-key=');
  });

  it('never downgrades the CA block when the certificate is unreadable', async () => {
    await initHub(edgeDir, env, log);
    await rm(hubPaths(edgeDir).caCert); // e.g. unreadable for the agent
    const missing = await writeEsphomeSecrets(edgeDir, {});
    assert.ok(!missing.includes('mqtt_ca_cert'));
    assert.match(await read('esphome/secrets.yaml'), /^mqtt_ca_cert: \|\n {2}-----BEGIN CERTIFICATE-----/m);
    assert.equal(await mode(hubPaths(edgeDir).certsDir), 0o755);
  });

  it('the agent (not root) can refresh secrets.yaml without edge-init', async () => {
    const missing = await writeEsphomeSecrets(edgeDir, { iot_wifi_ssid: 'x', iot_wifi_password: 'y', macmini_mqtt_ip: '1.2.3.4' });
    assert.deepEqual(missing.sort(), ['mqtt_ca_cert', 'mqtt_node_password', 'ota_password']);
  });
});
