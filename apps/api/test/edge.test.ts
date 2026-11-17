import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { checkHealth, loadConfig, readState, readStatus, run } from '../../edge-agent/src/agent';
import { admin, Client, designer, openBrief, retailer, sleep, startApp, type TestEnv } from './helpers';

let env: TestEnv;
// Subscriptions off: payments.test.ts covers the paywall.
before(async () => (env = await startApp({ DESIGNER_SUBSCRIPTION_REQUIRED: 'false' })));
after(() => env.close());

const enroll = (token: string, extra: Record<string, unknown> = {}) =>
  new Client(env.api).post('/edge/enroll', { enrollmentToken: token, agentVersion: '0.1.0', hostname: 'macmini', ...extra });

const hubGet = (credential: string, route: string, headers: Record<string, string> = {}) =>
  fetch(`${env.api}/edge/${route}`, { headers: { Authorization: `Bearer ${credential}`, ...headers } });
const hubPost = (credential: string, route: string, body: unknown) =>
  fetch(`${env.api}/edge/${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${credential}` },
    body: JSON.stringify(body),
  });

/** A retailer whose shop has an accepted design, and an enrolled hub. */
async function acceptedShopWithHub(tag: string) {
  const ops = await admin(env);
  const owner = await retailer(env, `${tag}-owner`);
  const d = await designer(env, `${tag}-designer`, { approve: ops });
  const { shop, brief } = await openBrief(env, owner);
  const { enrollmentToken, hub } = (await owner.post(`/shops/${shop.id}/hubs`, { name: 'Hub' })).data;
  const credential = (await enroll(enrollmentToken)).data.hubCredential as string;
  const accept = async () => {
    const p = (await d.post(`/briefs/${brief.id}/proposals`, { summary: 'Wine island and sensors', quoteUsd: 4000 })).data;
    const r = await owner.post(`/proposals/${p.id}/accept`);
    assert.equal(r.status, 200);
    return p;
  };
  return { owner, shop, brief, hub, credential, accept };
}

const beat = (credential: string) =>
  fetch(`${env.api}/edge/heartbeat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${credential}` },
    body: JSON.stringify({ agentVersion: '0.1.1', uptimeSeconds: 5 }),
  });

async function shopFor(owner: Client) {
  return (await owner.post('/shops', { name: 'Bottega', shopType: 'Grocer' })).data;
}

describe('hub enrollment', () => {
  it('lets only the shop owner (or an admin) add and see hubs', async () => {
    const A = await retailer(env, 'hub-owner');
    const B = await retailer(env, 'hub-other');
    const D = await designer(env, 'hub-designer');
    const ops = await admin(env);
    const shop = await shopFor(A);

    const created = await A.post(`/shops/${shop.id}/hubs`, { name: 'Back office Mac mini', hardwareModel: 'Mac mini M4' });
    assert.equal(created.status, 201);
    assert.match(created.data.enrollmentToken, /^sdhe_/);
    assert.equal(created.data.hub.state, 'awaiting_enrollment');
    assert.equal(created.data.hub.enrollment_token_hash, undefined, 'hashes never leave the API');

    assert.equal((await B.get(`/shops/${shop.id}/hubs`)).status, 404);
    assert.equal((await B.post(`/shops/${shop.id}/hubs`, { name: 'x' })).status, 404);
    assert.equal((await D.post(`/shops/${shop.id}/hubs`, { name: 'x' })).status, 403);
    assert.equal((await new Client(env.api).get(`/shops/${shop.id}/hubs`)).status, 401);
    assert.equal((await ops.get(`/shops/${shop.id}/hubs`)).data.length, 1);
    assert.equal((await A.post(`/shops/${shop.id}/hubs`, { name: '' })).status, 400);

    const listed = (await A.get(`/shops/${shop.id}/hubs`)).data;
    assert.equal(listed[0].id, created.data.hub.id);
    assert.equal(JSON.stringify(listed).includes(created.data.enrollmentToken), false, 'token shown only once');
  });

  it('trades a one-time token for a hub credential', async () => {
    const A = await retailer(env, 'hub-enroll');
    const shop = await shopFor(A);
    const { enrollmentToken, hub } = (await A.post(`/shops/${shop.id}/hubs`, { name: 'Hub' })).data;

    const first = await enroll(enrollmentToken, { hardwareModel: 'Mac mini M4 Pro' });
    assert.equal(first.status, 201);
    assert.equal(first.data.hubId, hub.id);
    assert.equal(first.data.shopName, 'Bottega');
    assert.match(first.data.hubCredential, /^sdhk_/);

    assert.equal((await enroll(enrollmentToken)).status, 401, 'token is single use');
    assert.equal((await enroll('sdhe_made-up-token')).status, 401);
    assert.equal((await new Client(env.api).post('/edge/enroll', { enrollmentToken: enrollmentToken })).status, 400, 'agentVersion required');

    const row = (await A.get(`/shops/${shop.id}/hubs`)).data[0];
    assert.equal(row.state, 'online');
    assert.equal(row.hostname, 'macmini');
    assert.equal(row.hardware_model, 'Mac mini M4 Pro');
    const stored = (await env.query(`SELECT enrollment_token_hash, credential_hash FROM edge_hubs WHERE id = $1`, [hub.id])).rows[0];
    assert.equal(stored.enrollment_token_hash, null);
    assert.notEqual(stored.credential_hash, first.data.hubCredential, 'only the hash is stored');

    const r = await beat(first.data.hubCredential);
    assert.equal(r.status, 200);
    assert.equal(((await r.json()) as any).hubId, hub.id);
    assert.equal((await A.get(`/shops/${shop.id}/hubs`)).data[0].agent_version, '0.1.1');

    assert.equal((await beat('sdhk_wrong')).status, 401);
    assert.equal((await new Client(env.api).post('/edge/heartbeat', {})).status, 401);
  });

  it('rejects expired tokens and shows the hub as offline when it goes quiet', async () => {
    const A = await retailer(env, 'hub-expiry');
    const shop = await shopFor(A);
    const { enrollmentToken, hub } = (await A.post(`/shops/${shop.id}/hubs`, { name: 'Hub' })).data;
    await env.query(`UPDATE edge_hubs SET enrollment_expires_at = now() - interval '1 minute' WHERE id = $1`, [hub.id]);
    assert.equal((await A.get(`/shops/${shop.id}/hubs`)).data[0].state, 'enrollment_expired');
    assert.equal((await enroll(enrollmentToken)).status, 401);

    const fresh = (await A.post(`/shops/${shop.id}/hubs/${hub.id}/enrollment-token`)).data;
    assert.equal(fresh.hub.state, 'awaiting_enrollment');
    assert.equal((await enroll(fresh.enrollmentToken)).status, 201);

    await env.query(`UPDATE edge_hubs SET last_seen_at = now() - interval '10 minutes' WHERE id = $1`, [hub.id]);
    assert.equal((await A.get(`/shops/${shop.id}/hubs`)).data[0].state, 'offline');
  });

  it('a new token or removing the hub cuts off the old credential', async () => {
    const A = await retailer(env, 'hub-revoke');
    const B = await retailer(env, 'hub-revoke-other');
    const shop = await shopFor(A);
    const { enrollmentToken, hub } = (await A.post(`/shops/${shop.id}/hubs`, { name: 'Hub' })).data;
    const cred1 = (await enroll(enrollmentToken)).data.hubCredential;

    // Moving to replacement hardware.
    const next = (await A.post(`/shops/${shop.id}/hubs/${hub.id}/enrollment-token`)).data;
    assert.equal((await beat(cred1)).status, 401);
    const cred2 = (await enroll(next.enrollmentToken)).data.hubCredential;
    assert.equal((await beat(cred2)).status, 200);

    assert.equal((await B.del(`/shops/${shop.id}/hubs/${hub.id}`)).status, 404);
    const removed = await A.del(`/shops/${shop.id}/hubs/${hub.id}`);
    assert.equal(removed.data.state, 'revoked');
    assert.equal((await beat(cred2)).status, 401);
    assert.equal((await A.post(`/shops/${shop.id}/hubs/${hub.id}/enrollment-token`)).status, 409);
  });
});

describe('edge-agent against the real API', () => {
  it('enrolls from ENROLLMENT_TOKEN and keeps the hub online', async () => {
    const A = await retailer(env, 'hub-agent');
    const shop = await shopFor(A);
    const { enrollmentToken, hub } = (await A.post(`/shops/${shop.id}/hubs`, { name: 'Hub' })).data;
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'edge-agent-it-'));
    try {
      const cfg = {
        ...loadConfig({ PLATFORM_URL: env.api.replace(/\/api$/, ''), EDGE_ALLOW_HTTP: 'true', ENROLLMENT_TOKEN: enrollmentToken, DATA_DIR: dataDir, HUB_HOSTNAME: 'shop-hub' }, '0.1.0-test'),
        log: () => {},
      };
      const stop = new AbortController();
      const done = run(cfg, { signal: stop.signal, intervalMs: 20 });
      for (let i = 0; i < 200 && !(await checkHealth(dataDir)).healthy; i++) await sleep(20);
      stop.abort();
      await done;

      assert.equal((await checkHealth(dataDir)).healthy, true);
      assert.equal((await readState(dataDir))?.hubId, hub.id);
      const row = (await A.get(`/shops/${shop.id}/hubs`)).data[0];
      assert.equal(row.state, 'online');
      assert.equal(row.agent_version, '0.1.0-test');
      assert.equal(row.hostname, 'shop-hub');
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
});

describe('configuration delivery', () => {
  it('serves the accepted design as a bundle the hub confirms', async () => {
    const { owner, shop, hub, credential, accept } = await acceptedShopWithHub('cfg');

    // No accepted design yet.
    assert.equal(((await (await beat(credential)).json()) as any).config, null);
    assert.equal((await hubGet(credential, 'config')).status, 404);
    assert.equal((await owner.get(`/shops/${shop.id}/hubs`)).data[0].config_state, 'no_design');

    const proposal = await accept();
    const { config } = (await (await beat(credential)).json()) as any;
    assert.match(config.version, /^[0-9a-f]{16}$/);
    assert.equal(config.proposalId, proposal.id);
    assert.equal((await owner.get(`/shops/${shop.id}/hubs`)).data[0].config_state, 'not_downloaded');

    const r = await hubGet(credential, 'config');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('etag'), `"${config.version}"`);
    const bundle = (await r.json()) as any;
    assert.equal(bundle.version, config.version);
    const paths = bundle.files.map((f: any) => f.path);
    assert.ok(paths.includes('docker-compose.yml'));
    assert.ok(paths.includes('.shopdesign/design.json'));
    const nodeFiles = paths.filter((p: string) => p.startsWith('esphome/'));
    assert.ok(nodeFiles.length > 0);
    for (const p of paths) assert.match(p, /^(docker-compose\.yml|esphome\/[a-z0-9_]+\.yaml|\.shopdesign\/design\.json)$/);

    const compose = bundle.files.find((f: any) => f.path === 'docker-compose.yml').content;
    assert.match(compose, /^name: shopdesign-edge$/m);
    assert.match(compose, /edge-agent:/);
    assert.match(compose, /# ShopDesign hub stack — Bottega/);
    const design = JSON.parse(bundle.files.find((f: any) => f.path === '.shopdesign/design.json').content);
    assert.equal(design.proposalId, proposal.id);
    assert.equal(design.nodes.filter((n: any) => n.esphomeConfig).length, nodeFiles.length);
    const all = JSON.stringify(bundle);
    assert.ok(!all.includes('12 Secret Lane'), 'shop address not in the bundle');
    for (const f of bundle.files.filter((f: any) => f.path.startsWith('esphome/'))) {
      for (const m of f.content.matchAll(/^\s*(password|ssid|key|broker|tlv):\s*(.*)$/gm)) assert.match(m[2], /^!secret /, `${f.path}: ${m[0]}`);
    }

    assert.equal((await hubGet(credential, 'config', { 'If-None-Match': `"${config.version}"` })).status, 304);

    assert.equal((await hubPost(credential, 'config/downloaded', { version: '0123456789abcdef' })).status, 409);
    const ack = await hubPost(credential, 'config/downloaded', { version: config.version });
    assert.equal(ack.status, 200);
    const devices = (await env.query(`SELECT hub_id FROM devices WHERE shop_id = $1`, [shop.id])).rows;
    assert.ok(devices.length > 0 && devices.every((d) => d.hub_id === hub.id), 'planned devices now belong to the hub');
    const row = (await owner.get(`/shops/${shop.id}/hubs`)).data[0];
    assert.equal(row.config_state, 'current');
    assert.equal(row.config_version, config.version);
  });

  it("never serves another shop's design", async () => {
    const a = await acceptedShopWithHub('cfg-a');
    await a.accept();
    const other = await retailer(env, 'cfg-b');
    const shopB = (await other.post('/shops', { name: 'Other', shopType: 'Café' })).data;
    const { enrollmentToken } = (await other.post(`/shops/${shopB.id}/hubs`, { name: 'Hub B' })).data;
    const credB = (await enroll(enrollmentToken)).data.hubCredential;
    assert.equal((await hubGet(credB, 'config')).status, 404);
    assert.equal((await hubGet('sdhk_nope', 'config')).status, 401);
    assert.equal((await new Client(env.api).get('/edge/config')).status, 401);
  });

  it('the real agent writes the bundle into the edge folder', async () => {
    const { owner, shop, accept } = await acceptedShopWithHub('cfg-agent');
    await accept();
    const { enrollmentToken } = (await owner.post(`/shops/${shop.id}/hubs`, { name: 'Agent hub' })).data;
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'edge-agent-cfg-'));
    const edgeDir = await mkdtemp(path.join(os.tmpdir(), 'edge-dir-cfg-'));
    try {
      const cfg = {
        ...loadConfig(
          { PLATFORM_URL: env.api.replace(/\/api$/, ''), EDGE_ALLOW_HTTP: 'true', ENROLLMENT_TOKEN: enrollmentToken, DATA_DIR: dataDir, EDGE_DIR: edgeDir, IOT_WIFI_SSID: 'ShopIoT' },
          '0.2.0-test'
        ),
        log: () => {},
      };
      const stop = new AbortController();
      const done = run(cfg, { signal: stop.signal, intervalMs: 20 });
      for (let i = 0; i < 250 && !(await readStatus(dataDir))?.configVersion; i++) await sleep(20);
      stop.abort();
      await done;

      const esphome = await readdir(path.join(edgeDir, 'esphome'));
      assert.ok(esphome.includes('secrets.yaml'));
      assert.ok(esphome.filter((f) => f !== 'secrets.yaml').length > 0);
      assert.match(await readFile(path.join(edgeDir, 'docker-compose.yml'), 'utf8'), /edge-agent:/);
      assert.match(await readFile(path.join(edgeDir, 'esphome/secrets.yaml'), 'utf8'), /iot_wifi_ssid: "ShopIoT"/);
      const hubs = (await owner.get(`/shops/${shop.id}/hubs`)).data;
      assert.equal(hubs.find((h: any) => h.name === 'Agent hub').config_state, 'current');
    } finally {
      await rm(dataDir, { recursive: true, force: true });
      await rm(edgeDir, { recursive: true, force: true });
    }
  });
});
