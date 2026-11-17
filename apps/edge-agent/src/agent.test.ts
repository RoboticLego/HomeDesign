import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { checkHealth, ensureEnrolled, FatalError, loadConfig, readConfigRecord, readState, readStatus, run, syncConfig, type AgentConfig } from './agent';

// Unit tests against a fake platform. apps/api/test/edge.test.ts runs the
// agent against the real API.

interface Fake {
  url: string;
  calls: { path: string; auth?: string; body: any }[];
  tokens: Set<string>;
  credentials: Set<string>;
  down: boolean;
  bundle: { version: string; proposalId: string; files: { path: string; content: string; sha256: string }[] } | null;
  close: () => Promise<void>;
}

async function fakePlatform(): Promise<Fake> {
  const f = { calls: [], tokens: new Set<string>(), credentials: new Set<string>(), down: false, bundle: null } as unknown as Fake;
  let n = 0;
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    f.calls.push({ path: req.url!, auth: req.headers.authorization, body });
    const json = (status: number, data: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (f.down) return json(503, { error: 'Service unavailable' });
    if (req.url === '/api/edge/enroll') {
      if (!f.tokens.delete(body.enrollmentToken)) return json(401, { error: 'This enrollment token is not valid.' });
      const cred = `sdhk_cred${++n}`;
      f.credentials.add(cred);
      return json(201, { hubId: `hub-${n}`, hubName: 'Back office', shopId: 'shop-1', shopName: 'Bottega', hubCredential: cred, heartbeatIntervalSeconds: 60 });
    }
    if (req.url === '/api/edge/heartbeat') {
      if (!f.credentials.has(req.headers.authorization?.replace('Bearer ', '') ?? '')) return json(401, { error: 'not registered' });
      return json(200, { heartbeatIntervalSeconds: 60, config: f.bundle && { version: f.bundle.version } });
    }
    if (req.url === '/api/edge/config') return f.bundle ? json(200, f.bundle) : json(404, { error: 'No design' });
    if (req.url === '/api/edge/config/downloaded') return json(body.version === f.bundle?.version ? 200 : 409, { ok: true });
    json(404, {});
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  f.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  f.close = () => new Promise((r) => server.close(() => r()));
  return f;
}

let fake: Fake;
let dataDir: string;
let edgeDir: string;

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
function bundle(version: string, files: Record<string, string>) {
  return { version, proposalId: 'p-1', files: Object.entries(files).map(([path, content]) => ({ path, content, sha256: sha(content) })) };
}
const logs: string[] = [];

const config = (over: Partial<AgentConfig> = {}): AgentConfig => ({
  ...loadConfig({ PLATFORM_URL: fake.url, EDGE_ALLOW_HTTP: 'true', DATA_DIR: dataDir, EDGE_DIR: edgeDir, HUB_HOSTNAME: 'macmini' }, 'test'),
  log: (m) => logs.push(m),
  ...over,
});

/** Runs the agent until `until()` holds, then stops it. */
async function runUntil(cfg: AgentConfig, until: () => Promise<boolean>) {
  const stop = new AbortController();
  const done = run(cfg, { signal: stop.signal, retryBaseMs: 10, maxRetryMs: 20, intervalMs: 10 });
  const deadline = Date.now() + 5000;
  while (!(await until())) {
    if (Date.now() > deadline) throw new Error(`timed out; logs:\n${logs.join('\n')}`);
    await new Promise((r) => setTimeout(r, 10));
  }
  stop.abort();
  await done;
}

beforeEach(async () => {
  fake = await fakePlatform();
  dataDir = await mkdtemp(path.join(os.tmpdir(), 'edge-agent-'));
  edgeDir = await mkdtemp(path.join(os.tmpdir(), 'edge-dir-'));
  logs.length = 0;
});
afterEach(async () => {
  await fake.close();
  await rm(dataDir, { recursive: true, force: true });
  await rm(edgeDir, { recursive: true, force: true });
});

describe('config', () => {
  it('requires PLATFORM_URL over https unless EDGE_ALLOW_HTTP=true', () => {
    assert.throws(() => loadConfig({}, 'v'), FatalError);
    assert.throws(() => loadConfig({ PLATFORM_URL: 'http://platform.example' }, 'v'), /https/);
    assert.throws(() => loadConfig({ PLATFORM_URL: 'not a url' }, 'v'), /not a valid URL/);
    const c = loadConfig({ PLATFORM_URL: 'https://platform.example/', ENROLLMENT_TOKEN: '  ' }, 'v');
    assert.equal(c.platformUrl, 'https://platform.example');
    assert.equal(c.enrollmentToken, null);
    assert.equal(c.dataDir, '/data');
  });
});

describe('enrollment', () => {
  it('trades the token for a credential once and keeps it private', async () => {
    fake.tokens.add('sdhe_one');
    const state = await ensureEnrolled(config({ enrollmentToken: 'sdhe_one' }));
    assert.equal(state.hubCredential, 'sdhk_cred1');
    assert.equal(fake.calls[0].body.hostname, 'macmini');
    assert.equal((await stat(path.join(dataDir, 'hub.json'))).mode & 0o777, 0o600);

    // Restart with the same (now used) token: no new enrollment call.
    const again = await ensureEnrolled(config({ enrollmentToken: 'sdhe_one' }));
    assert.equal(again.hubId, state.hubId);
    assert.equal(fake.calls.length, 1);
    // And without the token, once enrolled.
    assert.equal((await ensureEnrolled(config({ enrollmentToken: null }))).hubId, state.hubId);
  });

  it('explains a bad token and a missing one', async () => {
    await assert.rejects(ensureEnrolled(config({ enrollmentToken: 'sdhe_wrong' })), (e) => e instanceof FatalError && /not valid/.test(e.message));
    await assert.rejects(ensureEnrolled(config({ enrollmentToken: null })), /not enrolled yet/);
    assert.equal(await readState(dataDir), null);
  });

  it('re-enrolls when given a new token', async () => {
    fake.tokens.add('sdhe_one');
    fake.tokens.add('sdhe_two');
    await ensureEnrolled(config({ enrollmentToken: 'sdhe_one' }));
    const next = await ensureEnrolled(config({ enrollmentToken: 'sdhe_two' }));
    assert.equal(next.hubCredential, 'sdhk_cred2');
    assert.match(logs.join('\n'), /re-enrolling/);
  });
});

describe('run loop', () => {
  it('enrolls, sends heartbeats and reports healthy', async () => {
    fake.tokens.add('sdhe_one');
    await runUntil(config({ enrollmentToken: 'sdhe_one' }), async () => fake.calls.filter((c) => c.path === '/api/edge/heartbeat').length >= 2);
    const beat = fake.calls.find((c) => c.path === '/api/edge/heartbeat')!;
    assert.equal(beat.auth, 'Bearer sdhk_cred1');
    assert.equal(beat.body.agentVersion, 'test');
    assert.equal((await readStatus(dataDir))?.state, 'ok');
    assert.equal((await checkHealth(dataDir)).healthy, true);
    assert.equal((await checkHealth(dataDir, Date.now() + 10 * 60_000)).healthy, false, 'stale heartbeat is unhealthy');
  });

  it('retries while the platform is down, then recovers', async () => {
    fake.tokens.add('sdhe_one');
    fake.down = true;
    await runUntil(config({ enrollmentToken: 'sdhe_one' }), async () => {
      if (fake.calls.length >= 3) fake.down = false;
      return (await readStatus(dataDir))?.state === 'ok';
    });
    assert.match(logs.join('\n'), /Retrying in/);
  });

  it('stops and explains when the platform no longer knows the hub', async () => {
    fake.tokens.add('sdhe_one');
    await ensureEnrolled(config({ enrollmentToken: 'sdhe_one' }));
    fake.credentials.clear(); // removed on the platform
    await runUntil(config({ enrollmentToken: 'sdhe_one' }), async () => (await readStatus(dataDir))?.state === 'fatal');
    const status = (await readStatus(dataDir))!;
    assert.match(status.message!, /new enrollment token/);
    assert.equal((await checkHealth(dataDir)).healthy, false);
    const beats = fake.calls.filter((c) => c.path === '/api/edge/heartbeat').length;
    assert.equal(beats, 1, 'does not keep hammering the platform');
  });
});

describe('configuration delivery', () => {
  const v1 = () =>
    bundle('aaaaaaaaaaaaaaaa', {
      'docker-compose.yml': 'name: shopdesign-edge # shop stack\n',
      'esphome/xiao_zone_1.yaml': 'esphome:\n  name: xiao_zone_1\n',
      'esphome/xiao_door.yaml': 'esphome:\n  name: xiao_door\n',
      '.shopdesign/design.json': '{"proposalId":"p-1"}\n',
    });

  async function enrolled(over: Partial<AgentConfig> = {}) {
    fake.tokens.add('sdhe_one');
    const cfg = config({ enrollmentToken: 'sdhe_one', ...over });
    return { cfg, state: await ensureEnrolled(cfg) };
  }

  it('writes the bundle, keeps the original compose file and makes local secrets', async () => {
    await writeFile(path.join(edgeDir, 'docker-compose.yml'), 'name: starting-stack\n');
    const { cfg, state } = await enrolled({ localSecrets: { iot_wifi_ssid: 'ShopIoT', macmini_mqtt_ip: '192.168.1.20' } });
    fake.bundle = v1();

    const record = await syncConfig(cfg, state, fake.bundle.version);
    assert.equal(record?.version, 'aaaaaaaaaaaaaaaa');
    assert.equal(await readFile(path.join(edgeDir, 'docker-compose.yml'), 'utf8'), 'name: shopdesign-edge # shop stack\n');
    assert.equal(await readFile(path.join(edgeDir, 'docker-compose.yml.orig'), 'utf8'), 'name: starting-stack\n');
    assert.ok(await readFile(path.join(edgeDir, 'esphome/xiao_door.yaml'), 'utf8'));
    assert.ok(fake.calls.some((c) => c.path === '/api/edge/config/downloaded' && c.body.version === 'aaaaaaaaaaaaaaaa'));

    const secretsFile = path.join(edgeDir, 'esphome/secrets.yaml');
    const secrets = await readFile(secretsFile, 'utf8');
    assert.equal((await stat(secretsFile)).mode & 0o777, 0o600);
    assert.match(secrets, /^iot_wifi_ssid: "ShopIoT"$/m);
    assert.match(secrets, /^macmini_mqtt_ip: "192\.168\.1\.20"$/m);
    assert.match(secrets, /^iot_wifi_password: "CHANGE-ME"$/m);
    assert.match(secrets, /^esphome_api_key: "[A-Za-z0-9+/]{43}="$/m);
    assert.match(logs.join('\n'), /set iot_wifi_password in esphome\/secrets\.yaml/);
    assert.ok(!fake.calls.some((c) => JSON.stringify(c.body).includes('ShopIoT')), 'secrets never sent');

    // Same version again: nothing downloaded.
    const before = fake.calls.length;
    await syncConfig(cfg, state, 'aaaaaaaaaaaaaaaa');
    assert.equal(fake.calls.length, before);
  });

  it('updates to a new design: removes dropped nodes, keeps secrets', async () => {
    const { cfg, state } = await enrolled();
    fake.bundle = v1();
    await syncConfig(cfg, state, fake.bundle.version);
    const key = (await readFile(path.join(edgeDir, 'esphome/secrets.yaml'), 'utf8')).match(/esphome_api_key: (.*)/)![1];
    await writeFile(path.join(edgeDir, 'esphome/my-notes.yaml'), 'mine\n'); // not ours: left alone

    fake.bundle = bundle('bbbbbbbbbbbbbbbb', {
      'docker-compose.yml': 'name: shopdesign-edge # v2\n',
      'esphome/xiao_zone_1.yaml': 'esphome:\n  name: xiao_zone_1 # v2\n',
      '.shopdesign/design.json': '{"proposalId":"p-2"}\n',
    });
    await syncConfig({ ...cfg, localSecrets: { iot_wifi_password: 'hunter22' } }, state, fake.bundle.version);
    const files = (await readdir(path.join(edgeDir, 'esphome'))).sort();
    assert.deepEqual(files, ['my-notes.yaml', 'secrets.yaml', 'xiao_zone_1.yaml']);
    const secrets = await readFile(path.join(edgeDir, 'esphome/secrets.yaml'), 'utf8');
    assert.ok(secrets.includes(`esphome_api_key: ${key}`), 'API key kept');
    assert.match(secrets, /^iot_wifi_password: "hunter22"$/m);
    assert.equal(await stat(path.join(edgeDir, 'docker-compose.yml.orig')).catch(() => null), null, 'no backup of our own file');
    assert.equal((await readConfigRecord(dataDir))?.version, 'bbbbbbbbbbbbbbbb');
  });

  it('refuses files outside the allowed paths or with a bad checksum', async () => {
    const { cfg, state } = await enrolled();
    fake.bundle = bundle('cccccccccccccccc', { 'docker-compose.yml': 'x\n', '../.env': 'PLATFORM_URL=evil\n' });
    await assert.rejects(syncConfig(cfg, state, fake.bundle.version), /unexpected path/);
    fake.bundle = v1();
    fake.bundle.files[0].sha256 = 'f'.repeat(64);
    await assert.rejects(syncConfig(cfg, state, fake.bundle.version), /damaged/);
    assert.deepEqual(await readdir(edgeDir), [], 'nothing written');
    assert.equal(await readConfigRecord(dataDir), null);
  });

  it('keeps reporting in when the edge folder is not mounted', async () => {
    fake.tokens.add('sdhe_one');
    fake.bundle = v1();
    const cfg = config({ enrollmentToken: 'sdhe_one', edgeDir: path.join(edgeDir, 'missing') });
    await runUntil(cfg, async () => fake.calls.filter((c) => c.path === '/api/edge/heartbeat').length >= 3);
    const status = (await readStatus(dataDir))!;
    assert.equal(status.state, 'ok');
    assert.match(status.message!, /Can't write to/);
    assert.equal((await checkHealth(dataDir)).healthy, true);
    assert.equal(logs.filter((l) => l.includes('Configuration not updated')).length, 1, 'logged once, not every minute');
  });

  it('downloads during the run loop once a design is accepted', async () => {
    fake.tokens.add('sdhe_one');
    await runUntil(config({ enrollmentToken: 'sdhe_one' }), async () => {
      if (fake.calls.length >= 3 && !fake.bundle) fake.bundle = v1();
      return (await readStatus(dataDir))?.configVersion === 'aaaaaaaaaaaaaaaa';
    });
    assert.ok(await stat(path.join(edgeDir, 'esphome/xiao_zone_1.yaml')));
  });
});
