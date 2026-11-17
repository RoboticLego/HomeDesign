// Shared harness for API integration tests.
//
// Each test file runs in its own process (node --test). It starts fake
// Google / PayPal / speech-to-text servers, points the API at them through
// environment variables, then imports and starts the real app in-process
// against Postgres (TEST_DATABASE_URL). Email and file storage are in memory.

import { createHash, createSign, generateKeyPairSync, randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

// ---------------------------------------------------------------- fake external services

export interface Fakes {
  url: string;
  google: { nextUser: Record<string, unknown> };
  paypal: { subscriptions: Map<string, any>; orders: Map<string, any>; captureAmountOverride: string | null };
  close: () => Promise<void>;
}

async function startFakes(): Promise<Fakes> {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const codes = new Map<string, any>();
  const fakes = {
    google: { nextUser: { email: 'someone@gmail.example', sub: 'sub-1', name: 'Someone' } as Record<string, unknown> },
    paypal: { subscriptions: new Map<string, any>(), orders: new Map<string, any>(), captureAmountOverride: null as string | null },
  };
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const json = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://x');
    const body = await new Promise<Buffer>((r) => {
      const c: Buffer[] = [];
      req.on('data', (d) => c.push(d));
      req.on('end', () => r(Buffer.concat(c)));
    });
    const p = url.pathname;

    // --- Google OIDC
    if (p === '/google/auth') {
      const code = randomUUID();
      codes.set(code, { nonce: url.searchParams.get('nonce'), challenge: url.searchParams.get('code_challenge'), ...fakes.google.nextUser });
      res.writeHead(302, { Location: `${url.searchParams.get('redirect_uri')}?code=${code}&state=${url.searchParams.get('state')}` });
      return res.end();
    }
    if (p === '/google/token') {
      const f = new URLSearchParams(body.toString());
      const c = codes.get(f.get('code')!);
      codes.delete(f.get('code')!);
      if (!c) return json(res, 400, { error: 'invalid_grant' });
      if (createHash('sha256').update(f.get('code_verifier')!).digest('base64url') !== c.challenge) return json(res, 400, { error: 'pkce' });
      const now = Math.floor(Date.now() / 1000);
      const h = b64({ alg: 'RS256', kid: 'test-key' });
      const pl = b64({ iss: 'https://accounts.google.com', aud: 'test-client', sub: c.sub, email: c.email, email_verified: c.verified ?? true, name: c.name, nonce: c.nonce, iat: now, exp: now + 300 });
      let sig = createSign('RSA-SHA256').update(`${h}.${pl}`).sign(privateKey).toString('base64url');
      if (c.tamper) sig = sig.slice(0, -4) + 'AAAA';
      return json(res, 200, { id_token: `${h}.${pl}.${sig}` });
    }
    if (p === '/google/jwks') return json(res, 200, { keys: [jwk] });

    // --- Speech-to-text (OpenAI-compatible)
    if (p === '/stt/v1/audio/transcriptions') {
      const ok = body.includes(Buffer.from('name="model"')) && body.includes(Buffer.from('name="file"'));
      return json(res, ok ? 200 : 400, { text: 'The morning queue blocks the bean shelf.' });
    }

    // --- PayPal REST
    if (p === '/paypal/v1/oauth2/token') return json(res, 200, { access_token: 'fake-token', expires_in: 3600 });
    if (p === '/paypal/v1/billing/subscriptions' && req.method === 'POST') {
      const b = JSON.parse(body.toString());
      const id = `I-${randomUUID().slice(0, 8).toUpperCase()}`;
      fakes.paypal.subscriptions.set(id, { id, plan_id: b.plan_id, custom_id: b.custom_id, status: 'APPROVAL_PENDING' });
      return json(res, 201, { id, links: [{ rel: 'approve', href: `https://paypal.example/approve/${id}` }] });
    }
    const sub = p.match(/^\/paypal\/v1\/billing\/subscriptions\/([^/]+)(\/cancel)?$/);
    if (sub) {
      const s = fakes.paypal.subscriptions.get(sub[1]);
      if (!s) return json(res, 404, { name: 'RESOURCE_NOT_FOUND' });
      if (sub[2]) {
        s.status = 'CANCELLED';
        res.writeHead(204);
        return res.end();
      }
      return json(res, 200, { ...s, billing_info: { next_billing_time: new Date(Date.now() + 30 * 86400_000).toISOString() } });
    }
    if (p === '/paypal/v2/checkout/orders' && req.method === 'POST') {
      const b = JSON.parse(body.toString());
      const id = `O-${randomUUID().slice(0, 8).toUpperCase()}`;
      fakes.paypal.orders.set(id, { id, unit: b.purchase_units[0], status: 'CREATED' });
      return json(res, 201, { id, links: [{ rel: 'payer-action', href: `https://paypal.example/checkout/${id}` }] });
    }
    const cap = p.match(/^\/paypal\/v2\/checkout\/orders\/([^/]+)\/capture$/);
    if (cap) {
      const o = fakes.paypal.orders.get(cap[1]);
      if (!o) return json(res, 404, { name: 'RESOURCE_NOT_FOUND' });
      o.status = 'COMPLETED';
      const amount = { ...o.unit.amount, value: fakes.paypal.captureAmountOverride ?? o.unit.amount.value };
      return json(res, 201, {
        id: o.id,
        status: 'COMPLETED',
        purchase_units: [{ custom_id: o.unit.custom_id, payments: { captures: [{ id: `CAP-${o.id}`, status: 'COMPLETED', amount, custom_id: o.unit.custom_id }] } }],
      });
    }
    if (p === '/paypal/v1/notifications/verify-webhook-signature') {
      const b = JSON.parse(body.toString());
      return json(res, 200, { verification_status: b.transmission_sig === 'good-signature' ? 'SUCCESS' : 'FAILURE' });
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, ...fakes, close: () => new Promise((r) => server.close(() => r())) };
}

// ---------------------------------------------------------------- app under test

export interface TestEnv {
  api: string;
  fakes: Fakes;
  outbox: { to: string; subject: string; text: string }[];
  promoteAdmin: (email: string) => Promise<void>;
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>;
  close: () => Promise<void>;
}

/** Starts fakes + the real app. `env` lets a test file tweak settings (e.g. rate limits). */
export async function startApp(env: Record<string, string> = {}): Promise<TestEnv> {
  const fakes = await startFakes();
  const appPort = await freePort();
  Object.assign(process.env, {
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://shopdesign:shopdesign@localhost:5432/shopdesign_test',
    APP_URL: `http://127.0.0.1:${appPort}`,
    MAIL_TRANSPORT: 'memory',
    STORAGE_DRIVER: 'memory',
    RATE_LIMIT_SCALE: '1000',
    GOOGLE_CLIENT_ID: 'test-client',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    GOOGLE_AUTH_URL: `${fakes.url}/google/auth`,
    GOOGLE_TOKEN_URL: `${fakes.url}/google/token`,
    GOOGLE_JWKS_URL: `${fakes.url}/google/jwks`,
    STT_URL: `${fakes.url}/stt`,
    PAYPAL_API_BASE: `${fakes.url}/paypal`,
    PAYPAL_CLIENT_ID: 'pp-client',
    PAYPAL_CLIENT_SECRET: 'pp-secret',
    PAYPAL_WEBHOOK_ID: 'WH-TEST',
    PAYPAL_PLAN_STARTER: 'P-STARTER',
    PAYPAL_PLAN_PRO: 'P-PRO',
    ...env,
  });
  // Imported after the environment is set: modules read it at load time.
  const { migrate } = await import('../src/migrate');
  const { createApp } = await import('../src/app');
  const { pool } = await import('../src/db');
  const { outbox } = await import('../src/mailer');
  const { startTranscriber } = await import('../src/transcription');
  await migrate();
  await startTranscriber();
  const server = createApp().listen(appPort, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  return {
    api: `http://127.0.0.1:${appPort}/api`,
    fakes,
    outbox,
    query: (sql, params) => pool.query(sql, params as any[]),
    promoteAdmin: async (email) => void (await pool.query(`UPDATE users SET role = 'admin' WHERE lower(email) = lower($1)`, [email])),
    close: async () => {
      await new Promise((r) => server.close(r));
      await fakes.close();
      await pool.end();
    },
  };
}

async function freePort(): Promise<number> {
  const s = http.createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const port = (s.address() as AddressInfo).port;
  await new Promise((r) => s.close(r));
  return port;
}

// ---------------------------------------------------------------- HTTP client with cookies

export class Client {
  private cookies = new Map<string, string>();
  id = '';
  email = '';
  constructor(private api: string) {}

  private get cookie() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  async raw(method: string, path: string, body?: string | Uint8Array, headers: Record<string, string> = {}) {
    const url = path.startsWith('http') ? path : this.api + path;
    const r = await fetch(url, { method, body, redirect: 'manual', headers: { ...headers, ...(this.cookie ? { Cookie: this.cookie } : {}) } });
    for (const sc of r.headers.getSetCookie()) {
      const [kv] = sc.split(';');
      const i = kv.indexOf('=');
      const v = kv.slice(i + 1);
      v ? this.cookies.set(kv.slice(0, i), v) : this.cookies.delete(kv.slice(0, i));
    }
    return r;
  }

  async call(method: string, path: string, body?: unknown) {
    const r = await this.raw(method, path, body === undefined ? undefined : JSON.stringify(body), body === undefined ? {} : { 'Content-Type': 'application/json' });
    return { status: r.status, data: (await r.json().catch(() => ({}))) as any };
  }
  get = (p: string) => this.call('GET', p);
  post = (p: string, b: unknown = {}) => this.call('POST', p, b);
  put = (p: string, b: unknown) => this.call('PUT', p, b);
  patch = (p: string, b: unknown) => this.call('PATCH', p, b);
  del = (p: string) => this.call('DELETE', p);

  upload(query: string, buf: Buffer, header = true) {
    return this.raw('POST', `/files?${query}`, new Uint8Array(buf), {
      'Content-Type': 'application/octet-stream',
      ...(header ? { 'X-ShopDesign-Upload': '1' } : {}),
    });
  }
}

// ---------------------------------------------------------------- builders

let seq = 0;
export const unique = (tag: string) => `${tag}-${process.pid}-${Date.now()}-${++seq}@test.example`;

/** Latest 6-digit code emailed to `email`. */
export function lastCode(env: TestEnv, email: string): string {
  const m = [...env.outbox].reverse().find((x) => x.to === email && /\b\d{6}\b/.test(x.subject + x.text));
  if (!m) throw new Error(`No code emailed to ${email}`);
  return (m.subject + ' ' + m.text).match(/\b(\d{6})\b/)![1];
}

export async function retailer(env: TestEnv, tag = 'retailer'): Promise<Client> {
  const c = new Client(env.api);
  c.email = unique(tag);
  const r = await c.post('/signup/retailer', {
    email: c.email, password: 'testpass1234', displayName: tag, acceptTerms: true,
    businessName: tag, businessType: 'Café', city: 'Austin', country: 'US',
  });
  if (r.status !== 201) throw new Error(JSON.stringify(r.data));
  await c.post('/auth/email/verify', { code: lastCode(env, c.email) });
  c.id = (await c.get('/auth/me')).data.user.id;
  return c;
}

export async function designer(env: TestEnv, tag = 'designer', opts: { approve?: Client } = {}): Promise<Client> {
  const c = new Client(env.api);
  c.email = unique(tag);
  const r = await c.post('/signup/designer', {
    email: c.email, password: 'testpass1234', displayName: tag, acceptTerms: true,
    legalName: tag, portfolioUrls: ['behance.net/x'], yearsExperience: 5, city: 'Austin', country: 'US',
  });
  if (r.status !== 201) throw new Error(JSON.stringify(r.data));
  await c.post('/auth/email/verify', { code: lastCode(env, c.email) });
  await c.post('/signup/designer/verification/run');
  c.id = (await c.get('/auth/me')).data.user.id;
  if (opts.approve) await opts.approve.post(`/admin/designers/${c.id}/decision`, { decision: 'approved' });
  return c;
}

export async function admin(env: TestEnv): Promise<Client> {
  const c = await retailer(env, 'admin');
  await env.promoteAdmin(c.email);
  return c;
}

export const SPACE_CONFIG = {
  id: 'test',
  projectName: 'Test Shop',
  spaceType: 'Speciality grocer',
  dimensions: { areaSqm: 120, ceilingHeightM: 3, layoutType: 'open-plan', seatingCapacity: 0, floorplanImageUrl: null },
  intents: { tableOccupancy: false, queueForecasting: true, adaptiveAtmosphere: true, equipmentHealth: false },
  targets: { dailyFootfall: 400, peakWindow: '12:00–2:30 PM Lunch & Afternoon Laptops', staffCount: 3 },
  surroundings: { streetGlassGlare: false, denseWifiCongestion: false, noisyStreetTraffic: false, quietResidential: false },
  design: { interiorStyle: 'Warm Japandi', materialNotes: 'oak', lightingFixture: 'Recessed studio downlights', concealmentPreference: 'Ceiling canopy' },
};

/** A retailer with a shop, the sample grocer catalog and an open brief. */
export async function openBrief(env: TestEnv, owner: Client) {
  const { parseProductCsv, SAMPLE_GROCERY_CSV } = await import('@shopdesign/engine');
  const shop = (await owner.post('/shops', { name: 'Bottega', shopType: 'Grocer', address: '12 Secret Lane', areaSqm: 120 })).data;
  await owner.put(`/shops/${shop.id}/products`, parseProductCsv(SAMPLE_GROCERY_CSV).products);
  const brief = (await owner.post('/briefs', { shopId: shop.id, title: 'Refit Bottega', goals: 'More wine sales', budgetUsd: 20000, spaceConfig: SPACE_CONFIG, publish: true })).data;
  return { shop, brief };
}

export const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex'
);
export const WEBM = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.alloc(2000, 7)]);
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
