import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { currentStep, totpAt } from '../src/auth/totp';
import { Client, designer, lastCode, retailer, startApp, unique, type TestEnv } from './helpers';

let env: TestEnv;
before(async () => (env = await startApp()));
after(() => env.close());

describe('signup and email verification', () => {
  it('rejects weak passwords and duplicate emails', async () => {
    const c = new Client(env.api);
    const weak = await c.post('/signup/retailer', { email: unique('w'), password: 'short', displayName: 'x', acceptTerms: true, businessName: 'b', businessType: 'Café', city: 'x', country: 'US' });
    assert.equal(weak.status, 400);
    const r = await retailer(env);
    const dup = await new Client(env.api).post('/signup/retailer', { email: r.email.toUpperCase(), password: 'testpass1234', displayName: 'x', acceptTerms: true, businessName: 'b', businessType: 'Café', city: 'x', country: 'US' });
    assert.equal(dup.status, 409);
  });

  it('requires the emailed code before anything else', async () => {
    const c = new Client(env.api);
    c.email = unique('v');
    await c.post('/signup/designer', { email: c.email, password: 'testpass1234', displayName: 'd', acceptTerms: true, legalName: 'd', portfolioUrls: ['a.com'], yearsExperience: 1, city: 'x', country: 'US' });
    assert.equal((await c.post('/signup/designer/verification/run')).status, 403);
    assert.equal((await c.post('/auth/email/verify', { code: '000000' })).status, 400);
    assert.equal((await c.post('/auth/email/verify', { code: lastCode(env, c.email) })).status, 200);
    assert.equal((await c.get('/auth/me')).data.user.emailVerified, true);
  });

  it('designer registry is required for UK and EU countries', async () => {
    const r = await new Client(env.api).post('/signup/designer', { email: unique('uk'), password: 'testpass1234', displayName: 'd', acceptTerms: true, legalName: 'd', portfolioUrls: ['a.com'], yearsExperience: 1, city: 'London', country: 'GB' });
    assert.equal(r.status, 400);
    assert.ok(r.data.details.fieldErrors.registrationNumber);
  });
});

describe('login with two-step verification', () => {
  it('always asks for a second factor, by email', async () => {
    const r = await retailer(env);
    const anon = new Client(env.api);
    assert.equal((await anon.post('/auth/login', { email: r.email, password: 'wrong-password1' })).status, 401);
    const ch = (await anon.post('/auth/login', { email: r.email, password: 'testpass1234' })).data;
    assert.equal(ch.method, 'email');
    assert.equal((await anon.post('/auth/login/verify', { challengeToken: ch.challengeToken, code: '123456' })).status, 400);
    assert.equal((await anon.post('/auth/login/verify', { challengeToken: ch.challengeToken, code: lastCode(env, r.email) })).status, 200);
    assert.equal((await anon.get('/auth/me')).data.user.id, r.id);
    assert.equal((await anon.post('/auth/login/verify', { challengeToken: ch.challengeToken, code: lastCode(env, r.email) })).status, 400, 'challenge is single-use');
  });

  it('uses the authenticator app once enabled, blocks replays, accepts recovery codes once', async () => {
    const r = await retailer(env);
    const setup = (await r.post('/auth/totp/setup')).data;
    assert.match(setup.qrDataUrl, /^data:image\/png/);
    const enabled = (await r.post('/auth/totp/enable', { code: totpAt(setup.secret, currentStep()) })).data;
    assert.equal(enabled.recoveryCodes.length, 10);

    const c = new Client(env.api);
    let ch = (await c.post('/auth/login', { email: r.email, password: 'testpass1234' })).data;
    assert.equal(ch.method, 'totp');
    assert.equal((await c.post('/auth/login/verify', { challengeToken: ch.challengeToken, code: totpAt(setup.secret, currentStep()) })).status, 400, 'enrollment code cannot be replayed');
    assert.equal((await c.post('/auth/login/verify', { challengeToken: ch.challengeToken, code: totpAt(setup.secret, currentStep() + 1) })).status, 200);

    ch = (await c.post('/auth/login', { email: r.email, password: 'testpass1234' })).data;
    assert.equal((await c.post('/auth/login/verify', { challengeToken: ch.challengeToken, code: enabled.recoveryCodes[0].toUpperCase() })).status, 200);
    ch = (await c.post('/auth/login', { email: r.email, password: 'testpass1234' })).data;
    assert.equal((await c.post('/auth/login/verify', { challengeToken: ch.challengeToken, code: enabled.recoveryCodes[0] })).status, 400);
  });
});

describe('password reset', () => {
  it('same reply for unknown emails, single-use link, signs out everywhere', async () => {
    const r = await retailer(env);
    const anon = new Client(env.api);
    const unknown = await anon.post('/auth/password/forgot', { email: unique('nobody') });
    const known = await anon.post('/auth/password/forgot', { email: r.email });
    assert.deepEqual(unknown.data, known.data);
    const mail = [...env.outbox].reverse().find((m) => m.to === r.email && /reset-password\?token=/.test(m.text))!;
    const token = mail.text.match(/token=([\w-]+)/)![1];
    assert.equal((await anon.post('/auth/password/reset', { token, password: 'abc' })).status, 400);
    assert.equal((await anon.post('/auth/password/reset', { token, password: 'newpassword42' })).status, 200);
    assert.equal((await anon.post('/auth/password/reset', { token, password: 'newpassword43' })).status, 400);
    assert.equal((await r.get('/auth/me')).data.user, null, 'old session revoked');
    assert.equal((await anon.post('/auth/login', { email: r.email, password: 'testpass1234' })).status, 401);
    assert.equal((await anon.post('/auth/login', { email: r.email, password: 'newpassword42' })).data.method, 'email');
  });
});

describe('CSRF and sessions', () => {
  it('rejects form-encoded posts and anonymous access', async () => {
    const r = await retailer(env);
    const res = await r.raw('POST', '/auth/logout', 'a=1', { 'Content-Type': 'application/x-www-form-urlencoded' });
    assert.equal(res.status, 415);
    assert.equal((await new Client(env.api).get('/shops')).status, 401);
  });

  it('unverified designers are told why the board is closed', async () => {
    const d = await designer(env);
    const me = (await d.get('/auth/me')).data.user;
    assert.equal(me.designerStanding.canWork, false);
    assert.match(me.designerStanding.reason, /verified/);
    assert.equal((await d.get('/briefs')).status, 403);
  });
});
