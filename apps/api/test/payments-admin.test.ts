import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { admin, Client, designer, openBrief, retailer, startApp, type TestEnv } from './helpers';

// PayPal is "configured" (fake), so designers need an active subscription.
let env: TestEnv;
before(async () => (env = await startApp()));
after(() => env.close());

async function webhook(c: Client, event: Record<string, unknown>, sig = 'good-signature') {
  return c.raw('POST', '/payments/paypal/webhook', JSON.stringify(event), {
    'Content-Type': 'application/json',
    'paypal-transmission-sig': sig,
    'paypal-transmission-id': 't',
    'paypal-transmission-time': new Date().toISOString(),
    'paypal-auth-algo': 'SHA256withRSA',
    'paypal-cert-url': 'https://api.paypal.com/cert',
  });
}

describe('designer subscription gate', () => {
  it('approved designers must subscribe before seeing briefs', async () => {
    const ops = await admin(env);
    const D = await designer(env, 'sub');
    assert.equal((await D.post('/payments/subscription', { plan: 'pro' })).status, 403, 'must be verified first');
    await ops.post(`/admin/designers/${D.id}/decision`, { decision: 'approved' });
    const standing = (await D.get('/auth/me')).data.user.designerStanding;
    assert.equal(standing.subscriptionRequired, true);
    assert.match(standing.reason, /plan/);
    assert.equal((await D.get('/briefs')).status, 403);

    const created = (await D.post('/payments/subscription', { plan: 'pro' })).data;
    assert.match(created.approveUrl, /paypal\.example\/approve\//);
    const subId = created.approveUrl.split('/').pop();
    env.fakes.paypal.subscriptions.get(subId).status = 'ACTIVE'; // payer approves at PayPal
    const confirmed = (await D.post('/payments/subscription/confirm', { subscriptionId: subId })).data;
    assert.equal(confirmed.subscription.status, 'active');
    assert.equal((await D.get('/briefs')).status, 200);

    const other = await designer(env, 'thief', { approve: ops });
    assert.equal((await other.post('/payments/subscription/confirm', { subscriptionId: subId })).status, 403, "can't claim someone else's subscription");

    // PayPal tells us it was suspended (failed payment) → past_due → board closes.
    env.fakes.paypal.subscriptions.get(subId).status = 'SUSPENDED';
    assert.equal((await webhook(new Client(env.api), { id: `EV-${subId}`, event_type: 'BILLING.SUBSCRIPTION.SUSPENDED', resource: { id: subId } })).status, 200);
    assert.equal((await D.get('/briefs')).status, 403);
  });
});

describe('plan features', () => {
  it('Starter is capped at 5 new proposals a month; Pro is unlimited and listed first', async () => {
    const ops = await admin(env);
    const A = await retailer(env, 'plans');
    const S = await designer(env, 'starter', { approve: ops });
    const P = await designer(env, 'pro', { approve: ops });
    await env.query(`INSERT INTO designer_subscriptions (designer_id, plan, status, provider) VALUES ($1, 'starter', 'active', 'paypal')`, [S.id]);
    await env.query(`INSERT INTO designer_subscriptions (designer_id, plan, status, provider) VALUES ($1, 'pro', 'active', 'paypal')`, [P.id]);

    const briefs = [];
    for (let i = 0; i < 6; i++) briefs.push((await openBrief(env, A)).brief);

    for (const b of briefs.slice(0, 5)) {
      assert.equal((await S.post(`/briefs/${b.id}/proposals`, { summary: 'Plan', quoteUsd: 100 })).status, 201);
    }
    const blocked = await S.post(`/briefs/${briefs[5].id}/proposals`, { summary: 'Plan', quoteUsd: 100 });
    assert.equal(blocked.status, 403);
    assert.match(blocked.data.error, /5 new proposals a month/);

    // Last month's proposals don't count.
    await env.query(`UPDATE proposals SET created_at = now() - interval '40 days' WHERE designer_id = $1`, [S.id]);
    assert.equal((await S.post(`/briefs/${briefs[5].id}/proposals`, { summary: 'Plan', quoteUsd: 100 })).status, 201);

    for (const b of briefs) {
      const r = await P.post(`/briefs/${b.id}/proposals`, { summary: 'Pro plan', quoteUsd: 200 });
      assert.equal(r.status, 201, JSON.stringify(r.data));
    }
    // Pro was later, but is listed first and flagged for the retailer.
    const listed = (await A.get(`/briefs/${briefs[0].id}/proposals`)).data;
    assert.deepEqual(listed.map((r: any) => [r.summary, r.priority]), [['Pro plan', true], ['Plan', false]]);
  });
});

describe('design fee, payouts and admin views', () => {
  it('collects the fee, splits commission, pays out, and handles refunds', async () => {
    const ops = await admin(env);
    const A = await retailer(env, 'payer');
    const D = await designer(env, 'earner', { approve: ops });
    await env.query(`INSERT INTO designer_subscriptions (designer_id, plan, status, provider) VALUES ($1, 'pro', 'active', 'paypal')`, [D.id]);
    const { brief } = await openBrief(env, A);
    const p = (await D.post(`/briefs/${brief.id}/proposals`, { summary: 'Plan', quoteUsd: 1000 })).data;
    assert.equal((await A.post(`/payments/proposals/${p.id}/checkout`)).status, 404, 'only accepted proposals can be paid');
    await A.post(`/proposals/${p.id}/accept`);

    const checkout = (await A.post(`/payments/proposals/${p.id}/checkout`)).data;
    const orderId = checkout.approveUrl.split('/').pop();
    assert.equal((await D.post('/payments/orders/confirm', { orderId })).status, 403, 'only the payer confirms');
    const paid = (await A.post('/payments/orders/confirm', { orderId })).data;
    assert.equal(paid.payment.status, 'captured');
    assert.equal((await A.post(`/payments/proposals/${p.id}/checkout`)).status, 409, 'cannot pay twice');

    const earnings = (await D.get('/payments/earnings')).data;
    assert.equal(Number(earnings.payments[0].designer_amount), 900, '10% commission');
    assert.equal(earnings.payments[0].payout_status, 'due');
    assert.equal((await D.put('/payments/payout-email', { email: 'Pay.Me@Example.com' })).data.payoutEmail, 'pay.me@example.com');

    const summary = (await ops.get('/admin/finance/summary')).data;
    assert.ok(Number(summary.commission_earned) >= 100);
    const payouts = (await ops.get('/admin/payouts')).data;
    const mine = payouts.find((x: any) => x.designer_id === D.id);
    assert.equal(Number(mine.amount_due), 900);
    assert.equal(mine.payout_email, 'pay.me@example.com');
    assert.equal((await A.get('/admin/payouts')).status, 403, 'admins only');

    const ids = mine.items.map((i: any) => i.id);
    assert.equal((await ops.post(`/admin/payouts/${D.id}/mark-paid`, { reference: 'PP-TX-123', paymentIds: ids })).data.paid, 1);
    assert.equal((await ops.post(`/admin/payouts/${D.id}/mark-paid`, { reference: 'PP-TX-123', paymentIds: ids })).status, 409, 'no double payout');
    assert.equal((await D.get('/payments/earnings')).data.payments[0].payout_status, 'paid');
    assert.ok(env.outbox.some((m) => m.to === D.email && /payout/.test(m.subject)));

    // Webhooks: bad signature, duplicate, refund after payout is flagged.
    const pay = (await ops.get('/admin/payments?status=captured')).data.find((x: any) => x.provider_order_id === orderId);
    const refund = { id: `EV-R-${orderId}`, event_type: 'PAYMENT.CAPTURE.REFUNDED', resource: { id: 'RF-1', links: [{ rel: 'up', href: `https://api/v2/payments/captures/${pay.capture_id}` }] } };
    assert.equal((await webhook(new Client(env.api), refund, 'bad')).status, 400);
    assert.equal((await webhook(new Client(env.api), refund)).status, 200);
    assert.equal((await (await webhook(new Client(env.api), refund)).json() as any).duplicate, true);
    const after = (await ops.get('/admin/payments?status=refunded')).data.find((x: any) => x.id === pay.id);
    assert.equal(after.payout_status, 'paid', 'refund after payout stays visible for follow-up');
    assert.ok(Number((await ops.get('/admin/finance/summary')).data.refunded_after_payout) >= 1);
  });

  it('marks a capture failed if PayPal reports a different amount', async () => {
    const ops = await admin(env);
    const A = await retailer(env);
    const D = await designer(env, 'mismatch', { approve: ops });
    await env.query(`INSERT INTO designer_subscriptions (designer_id, plan, status, provider) VALUES ($1, 'pro', 'active', 'paypal')`, [D.id]);
    const { brief } = await openBrief(env, A);
    const p = (await D.post(`/briefs/${brief.id}/proposals`, { summary: 'Plan', quoteUsd: 500 })).data;
    await A.post(`/proposals/${p.id}/accept`);
    const orderId = (await A.post(`/payments/proposals/${p.id}/checkout`)).data.approveUrl.split('/').pop();
    env.fakes.paypal.captureAmountOverride = '5.00';
    try {
      assert.equal((await A.post('/payments/orders/confirm', { orderId })).status, 402);
    } finally {
      env.fakes.paypal.captureAmountOverride = null;
    }
  });

  it('admin users page shows account, usage and money, and can suspend', async () => {
    const ops = await admin(env);
    const A = await retailer(env, 'watched');
    await openBrief(env, A);
    const list = (await ops.get(`/admin/users?role=retailer&q=${encodeURIComponent(A.email)}`)).data;
    assert.equal(list.length, 1);
    assert.equal(list[0].shops, 1);
    assert.equal(list[0].briefs, 1);
    assert.equal(list[0].email_verified, true);
    assert.ok(list[0].last_active_at);
    const detail = (await ops.get(`/admin/users/${A.id}`)).data;
    assert.equal(detail.briefs.length, 1);
    assert.equal((await A.get('/admin/users')).status, 403);

    assert.equal((await ops.post(`/admin/users/${ops.id}/suspend`, { reason: 'self' })).status, 400);
    assert.equal((await ops.post(`/admin/users/${A.id}/suspend`, { reason: 'Fraud check' })).status, 200);
    assert.equal((await A.get('/auth/me')).data.user, null, 'signed out immediately');
    assert.equal((await new Client(env.api).post('/auth/login', { email: A.email, password: 'testpass1234' })).status, 403);
    assert.equal((await ops.get('/admin/users?status=suspended')).data.some((u: any) => u.id === A.id), true);
    assert.equal((await ops.post(`/admin/users/${A.id}/reactivate`)).status, 200);
    assert.equal((await new Client(env.api).post('/auth/login', { email: A.email, password: 'testpass1234' })).status, 200);
  });
});
