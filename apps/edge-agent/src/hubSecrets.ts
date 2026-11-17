import { execFile } from 'node:child_process';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { chmod, chown, mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

// Secrets that exist only on the shop's hub. Nothing in this file talks to the
// platform.
//
// `edge-init` (this image, run as root before the broker starts on every
// `docker compose up`) calls initHub():
//
//   secrets/local.json            generated passwords (MQTT logins, ESPHome, dashboards)
//   secrets/mqtt-ca.key           the hub's own certificate authority (never leaves the hub)
//   secrets/services/*.password   dashboard logins, mounted into those containers
//   mosquitto/config/mosquitto.conf, passwd (hashes only), acl
//   mosquitto/config/certs/       ca.crt, server.crt, server.key (TLS for the nodes)
//   esphome/secrets.yaml          what the node configs' !secret values resolve to
//
// The edge-agent itself (not root) only rewrites esphome/secrets.yaml when a
// new design arrives, from the same sources.

export const MQTT_USERS = ['edge-agent', 'homeassistant', 'xiao'] as const;
const MOSQUITTO_UID = 1883; // eclipse-mosquitto image
const PLACEHOLDER = 'CHANGE-ME';

export interface LocalSecrets {
  version: 1;
  mqtt: { 'edge-agent': string; homeassistant: string; xiao: string };
  esphome: { apiKey: string; otaPassword: string };
  dashboards: { esphome: string; grafana: string };
}

export const hubPaths = (edgeDir: string) => ({
  secretsDir: path.join(edgeDir, 'secrets'),
  servicesDir: path.join(edgeDir, 'secrets', 'services'),
  local: path.join(edgeDir, 'secrets', 'local.json'),
  caKey: path.join(edgeDir, 'secrets', 'mqtt-ca.key'),
  mosquittoDir: path.join(edgeDir, 'mosquitto', 'config'),
  certsDir: path.join(edgeDir, 'mosquitto', 'config', 'certs'),
  caCert: path.join(edgeDir, 'mosquitto', 'config', 'certs', 'ca.crt'),
  serverCert: path.join(edgeDir, 'mosquitto', 'config', 'certs', 'server.crt'),
  serverKey: path.join(edgeDir, 'mosquitto', 'config', 'certs', 'server.key'),
  serverSan: path.join(edgeDir, 'mosquitto', 'config', 'certs', 'server.san'),
  esphomeSecrets: path.join(edgeDir, 'esphome', 'secrets.yaml'),
});

const password = () => randomBytes(18).toString('base64url'); // 24 chars

async function readText(file: string) {
  return readFile(file, 'utf8').catch(() => null);
}

async function writeAtomic(file: string, content: string, mode: number) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, content, { mode });
  await chmod(tmp, mode);
  await rename(tmp, file);
}

export async function loadLocalSecrets(edgeDir: string): Promise<LocalSecrets | null> {
  const raw = await readText(hubPaths(edgeDir).local);
  return raw ? (JSON.parse(raw) as LocalSecrets) : null;
}

// ---------------------------------------------------------------- Mosquitto

/** Mosquitto 2 password-file entry: PBKDF2-SHA512, as mosquitto_passwd writes it. */
export function mosquittoHash(plain: string, salt = randomBytes(12), iterations = 101): string {
  const hash = pbkdf2Sync(plain, salt, iterations, 64, 'sha512');
  return `$7$${iterations}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export const MOSQUITTO_CONF = `# Managed by ShopDesign edge-init — rewritten on every \`docker compose up\`.
persistence true
persistence_location /mosquitto/data/
log_dest stdout
allow_anonymous false
password_file /mosquitto/config/passwd
acl_file /mosquitto/config/acl

# Inside the Docker network only (not published): Home Assistant, edge-agent.
listener 1883

# The shop LAN: XIAO nodes, TLS only.
listener 8883
cafile /mosquitto/config/certs/ca.crt
certfile /mosquitto/config/certs/server.crt
keyfile /mosquitto/config/certs/server.key
tls_version tlsv1.2
`;

export const MOSQUITTO_ACL = `# Managed by ShopDesign edge-init — rewritten on every \`docker compose up\`.

# The edge-agent reports node status and firmware to the platform, so that is
# all it may read. Sensor readings are out of its reach at the broker.
user edge-agent
topic read spatialforge/+/status
topic read spatialforge/+/text_sensor/firmware/state

# Home Assistant runs the shop's automations.
user homeassistant
topic readwrite #

# XIAO nodes share one login. Home Assistant discovery needs homeassistant/#;
# ESPHome Device Builder logs in with this same login (from esphome/secrets.yaml)
# and finds nodes through esphome/discover/#.
user xiao
topic readwrite homeassistant/#
topic readwrite esphome/discover/#

# Every client may use its own node topics only (client id = node name).
pattern readwrite spatialforge/%c/#
`;

// ---------------------------------------------------------------- certificates

async function openssl(args: string[]) {
  try {
    await run('openssl', args);
  } catch (err) {
    const e = err as { stderr?: string; message: string };
    throw new Error(`openssl ${args[0]} failed: ${(e.stderr || e.message).trim()}`);
  }
}

/**
 * The hub's own CA (kept for good: nodes are flashed with it) and a broker
 * certificate for `mosquitto`, `localhost` and the hub's LAN IP. The broker
 * certificate is renewed when the IP changes or it is within 30 days of expiry.
 */
export async function ensureCertificates(edgeDir: string, lanIp: string | null, log: (m: string) => void) {
  const p = hubPaths(edgeDir);
  await mkdir(p.certsDir, { recursive: true });
  if (!(await readText(p.caCert)) || !(await readText(p.caKey))) {
    await openssl([
      'req', '-x509', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
      '-keyout', p.caKey, '-out', p.caCert, '-days', '3650', '-subj', '/CN=ShopDesign hub CA',
      '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign',
    ]);
    await chmod(p.caKey, 0o600);
    log('Created the hub certificate authority (secrets/mqtt-ca.key).');
  }

  const san = ['DNS:mosquitto', 'DNS:localhost', 'IP:127.0.0.1', ...(lanIp ? [`IP:${lanIp}`] : [])].join(',');
  const current = await readText(p.serverSan);
  const fresh = current?.trim() === san && (await readText(p.serverCert)) &&
    (await openssl(['x509', '-in', p.serverCert, '-noout', '-checkend', String(30 * 86400)]).then(() => true, () => false));
  if (fresh) return { renewed: false, san };

  const csr = `${p.serverKey}.csr`;
  const ext = `${p.serverKey}.ext`;
  await writeFile(ext, `subjectAltName=${san}\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n`);
  try {
    await openssl(['req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', p.serverKey, '-out', csr, '-subj', '/CN=mosquitto']);
    await openssl(['x509', '-req', '-in', csr, '-CA', p.caCert, '-CAkey', p.caKey, '-set_serial', `0x${randomBytes(16).toString('hex')}`, '-days', '825', '-out', p.serverCert, '-extfile', ext]);
  } finally {
    await unlink(csr).catch(() => {});
    await unlink(ext).catch(() => {});
  }
  await chmod(p.serverKey, 0o600);
  await writeFile(p.serverSan, san + '\n');
  log(`Issued the MQTT broker certificate for ${san.replaceAll('DNS:', '').replaceAll('IP:', '')}.`);
  return { renewed: true, san };
}

// ---------------------------------------------------------------- esphome/secrets.yaml

/** secrets.yaml key -> .env variable; set in .env wins. */
export const SECRET_ENV: Record<string, string> = {
  iot_wifi_ssid: 'IOT_WIFI_SSID',
  iot_wifi_password: 'IOT_WIFI_PASSWORD',
  macmini_mqtt_ip: 'HUB_LAN_IP',
  thread_dataset_tlv: 'THREAD_DATASET_TLV',
};

interface YamlEntry {
  key: string | null; // null: comment/blank
  lines: string[];
}

/** Top-level entries of a flat YAML file, keeping block scalars (key: |) together. */
function parseFlatYaml(text: string): YamlEntry[] {
  const out: YamlEntry[] = [];
  for (const line of text.split('\n')) {
    const m = /^([A-Za-z0-9_]+):/.exec(line);
    if (m) out.push({ key: m[1], lines: [line] });
    else if (/^\s+\S/.test(line) && out.length && out[out.length - 1].key) out[out.length - 1].lines.push(line);
    else out.push({ key: null, lines: [line] });
  }
  while (out.length && out[out.length - 1].key === null && out[out.length - 1].lines[0] === '') out.pop();
  return out;
}

const scalar = (e: YamlEntry | undefined) => {
  if (!e || e.lines.length !== 1) return null;
  const v = e.lines[0].slice(e.lines[0].indexOf(':') + 1).trim().replace(/^"(.*)"$/, '$1');
  return v && v !== PLACEHOLDER ? v : null;
};

/**
 * Writes esphome/secrets.yaml: Wi-Fi and hub IP from .env (or kept), node
 * logins and keys from secrets/local.json, the CA certificate for TLS. Keys
 * it doesn't know are kept. Returns the keys that still need a real value.
 */
export async function writeEsphomeSecrets(edgeDir: string, localSecrets: Record<string, string>): Promise<string[]> {
  const p = hubPaths(edgeDir);
  const existing = parseFlatYaml(
    (await readText(p.esphomeSecrets)) ??
      '# Local secrets for the ESPHome node configs, kept on this hub only.\n# Written by ShopDesign from edge/.env and edge/secrets; values set in .env win.'
  );
  const byKey = new Map(existing.filter((e) => e.key).map((e) => [e.key!, e]));
  const local = await loadLocalSecrets(edgeDir);
  const ca = (await readText(p.caCert))?.trim() ?? null;

  const values: Record<string, string> = {};
  for (const key of Object.keys(SECRET_ENV)) values[key] = localSecrets[key] || scalar(byKey.get(key)) || PLACEHOLDER;
  values.esphome_api_key = local?.esphome.apiKey || scalar(byKey.get('esphome_api_key')) || randomBytes(32).toString('base64');
  values.ota_password = local?.esphome.otaPassword || scalar(byKey.get('ota_password')) || PLACEHOLDER;
  values.mqtt_node_password = local?.mqtt.xiao || scalar(byKey.get('mqtt_node_password')) || PLACEHOLDER;

  const managed = new Map<string, string[]>(Object.entries(values).map(([k, v]) => [k, [`${k}: ${JSON.stringify(v)}`]]));
  // If the CA can't be read here, keep the block already in the file rather
  // than downgrading it to a placeholder.
  const keptCa = byKey.get('mqtt_ca_cert');
  const caLines = ca
    ? ['mqtt_ca_cert: |', ...ca.split('\n').map((l) => `  ${l}`)]
    : keptCa && keptCa.lines.some((l) => l.includes('BEGIN CERTIFICATE'))
      ? keptCa.lines
      : [`mqtt_ca_cert: ${JSON.stringify(PLACEHOLDER)}`];
  managed.set('mqtt_ca_cert', caLines);

  const lines: string[] = [];
  const done = new Set<string>();
  for (const e of existing) {
    if (e.key && managed.has(e.key)) {
      lines.push(...managed.get(e.key)!);
      done.add(e.key);
    } else lines.push(...e.lines);
  }
  for (const [k, v] of managed) if (!done.has(k)) lines.push(...v);
  const content = lines.join('\n') + '\n';
  if (content !== (await readText(p.esphomeSecrets))) await writeAtomic(p.esphomeSecrets, content, 0o600);

  return [
    ...Object.entries(values).filter(([k, v]) => v === PLACEHOLDER && k !== 'thread_dataset_tlv').map(([k]) => k),
    ...(caLines.length > 1 ? [] : ['mqtt_ca_cert']),
  ];
}

// ---------------------------------------------------------------- edge-init

export interface InitResult {
  missing: string[];
  certificate: { renewed: boolean; san: string };
}

/** Runs as root in the edge-init container, before the broker starts. */
export async function initHub(edgeDir: string, env: NodeJS.ProcessEnv, log: (m: string) => void): Promise<InitResult> {
  const p = hubPaths(edgeDir);
  await mkdir(p.servicesDir, { recursive: true });
  await mkdir(p.certsDir, { recursive: true });
  // Explicit modes: don't depend on the umask or inherited ACLs of the folder.
  await chmod(p.secretsDir, 0o700);
  await chmod(p.servicesDir, 0o755);
  await chmod(p.mosquittoDir, 0o755);
  await chmod(p.certsDir, 0o755);

  // Generated once, then kept. An API key already in secrets.yaml is adopted
  // so nodes flashed before this step keep working.
  const old = parseFlatYaml((await readText(p.esphomeSecrets)) ?? '');
  const prev = await loadLocalSecrets(edgeDir);
  const secrets: LocalSecrets = {
    version: 1,
    mqtt: {
      'edge-agent': prev?.mqtt['edge-agent'] ?? password(),
      homeassistant: prev?.mqtt.homeassistant ?? password(),
      xiao: prev?.mqtt.xiao ?? password(),
    },
    esphome: {
      apiKey: prev?.esphome.apiKey ?? scalar(old.find((e) => e.key === 'esphome_api_key')) ?? randomBytes(32).toString('base64'),
      otaPassword: prev?.esphome.otaPassword ?? password(),
    },
    dashboards: { esphome: prev?.dashboards.esphome ?? password(), grafana: prev?.dashboards.grafana ?? password() },
  };
  if (!prev) log('Generated MQTT logins, ESPHome keys and dashboard passwords (secrets/local.json).');
  await writeAtomic(p.local, JSON.stringify(secrets, null, 2) + '\n', 0o600);
  await writeAtomic(path.join(p.servicesDir, 'esphome-dashboard.password'), secrets.dashboards.esphome, 0o644);
  await writeAtomic(path.join(p.servicesDir, 'grafana-admin.password'), secrets.dashboards.grafana, 0o644);

  const lanIp = env.HUB_LAN_IP?.trim() || null;
  if (!lanIp) log('HUB_LAN_IP is not set in .env: XIAO nodes need it to find and trust the broker.');
  const certificate = await ensureCertificates(edgeDir, lanIp, log);

  await writeAtomic(path.join(p.mosquittoDir, 'mosquitto.conf'), MOSQUITTO_CONF, 0o644);
  await writeAtomic(path.join(p.mosquittoDir, 'acl'), MOSQUITTO_ACL, 0o600);
  // Rewritten each time: same passwords, fresh salts.
  await writeAtomic(path.join(p.mosquittoDir, 'passwd'), MQTT_USERS.map((u) => `${u}:${mosquittoHash(secrets.mqtt[u])}`).join('\n') + '\n', 0o600);

  const missing = await writeEsphomeSecrets(
    edgeDir,
    Object.fromEntries(Object.entries(SECRET_ENV).map(([k, name]) => [k, env[name]?.trim() ?? '']).filter(([, v]) => v))
  );

  // Running as root: hand files to the services that read them.
  if (process.getuid?.() === 0) {
    const owner = (await stat(edgeDir)).uid; // the hub's user, who owns the edge folder
    for (const f of [p.secretsDir, p.local, p.caKey, p.esphomeSecrets, path.dirname(p.esphomeSecrets)]) await chown(f, owner, owner).catch(() => {});
    for (const f of ['passwd', 'acl', 'certs/server.key']) await chown(path.join(p.mosquittoDir, f), MOSQUITTO_UID, MOSQUITTO_UID);
  }
  return { missing, certificate };
}
