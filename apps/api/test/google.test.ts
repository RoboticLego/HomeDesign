import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { currentStep, totpAt } from '../src/auth/totp';
import { Client, designer, retailer, startApp, unique, type TestEnv } from './helpers';

let env: TestEnv;
before(async () => (env = await startApp()));
after(() => env.close());

/** Walks the redirect chain start → fake Google → callback; returns where the app sends the browser. */
async function googleSignIn(c: Client, user: Record<string, unknown>, role?: string) {
  env.fakes.google.nextUser = user;
  let r = await c.raw('GET', `/auth/google/start${role ? `?role=${role}` : ''}`);
  r = await c.raw('GET', r.headers.get('location')!);
  r = await c.raw('GET', r.headers.get('location')!);
  return r.headers.get('location')!;
}

describe('Google sign-in', () => {
  it('is advertised as available', async () => {
    assert.equal((await new Client(env.api).get('/auth/providers')).data.google, true);
  });

  it('new user without a role is sent to choose one', async () => {
    const loc = await googleSignIn(new Client(env.api), { email: unique('n'), sub: unique('sub') });
    assert.match(loc, /\/signup\?google=no-account$/);
  });

  it('creates an account, then requires profile completion', async () => {
    const c = new Client(env.api);
    const email = unique('g');
    const sub = unique('sub');
    assert.match(await googleSignIn(c, { email, sub, name: 'Gina' }, 'retailer'), /\/signup\?complete=1$/);
    let me = (await c.get('/auth/me')).data.user;
    assert.equal(me.role, 'retailer');
    assert.equal(me.emailVerified, true);
    assert.equal(me.profileComplete, false);
    assert.equal(me.hasPassword, false);
    assert.equal((await c.post('/signup/retailer/profile', { businessName: 'Gina Deli', businessType: 'Café', city: 'Leeds', country: 'GB', acceptTerms: true })).status, 201);
    me = (await c.get('/auth/me')).data.user;
    assert.equal(me.profileComplete, true);
    assert.match(await googleSignIn(new Client(env.api), { email, sub }), /\/shops$/, 'returning user goes home');
  });

  it('links an existing account by verified email, but not a second Google login', async () => {
    const d = await designer(env);
    const c = new Client(env.api);
    assert.match(await googleSignIn(c, { email: d.email, sub: unique('sub') }), /\/board$/);
    assert.equal((await c.get('/auth/me')).data.user.id, d.id);
    assert.match(await googleSignIn(new Client(env.api), { email: d.email, sub: unique('imposter') }), /error=google-other-account/);
  });

  it('still requires the authenticator app', async () => {
    const r = await retailer(env);
    const setup = (await r.post('/auth/totp/setup')).data;
    await r.post('/auth/totp/enable', { code: totpAt(setup.secret, currentStep()) });
    const c = new Client(env.api);
    const loc = await googleSignIn(c, { email: r.email, sub: unique('sub') });
    assert.match(loc, /\/login\?challenge=/);
    assert.equal((await c.get('/auth/me')).data.user, null, 'not signed in yet');
    const token = new URL(loc).searchParams.get('challenge');
    assert.equal((await c.post('/auth/login/verify', { challengeToken: token, code: totpAt(setup.secret, currentStep() + 1) })).status, 200);
  });

  it('refuses tampered tokens, unverified emails and forged state', async () => {
    assert.match(await googleSignIn(new Client(env.api), { email: unique('t'), sub: unique('s'), tamper: true }), /error=google-failed/);
    assert.match(await googleSignIn(new Client(env.api), { email: unique('u'), sub: unique('s'), verified: false }, 'retailer'), /error=google-failed/);
    const c = new Client(env.api);
    env.fakes.google.nextUser = { email: unique('f'), sub: unique('s') };
    const start = await c.raw('GET', '/auth/google/start?role=retailer');
    const back = await c.raw('GET', start.headers.get('location')!);
    const forged = back.headers.get('location')!.replace(/state=[^&]+/, 'state=forged');
    assert.match((await c.raw('GET', forged)).headers.get('location')!, /error=google-state/);
  });
});
