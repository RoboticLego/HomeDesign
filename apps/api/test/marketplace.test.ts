import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { admin, Client, designer, openBrief, retailer, SPACE_CONFIG, startApp, type TestEnv } from './helpers';

// Subscriptions are off here (DESIGNER_SUBSCRIPTION_REQUIRED=false) so this
// file covers access rules on their own; payments.test.ts covers the paywall.
let env: TestEnv;
before(async () => (env = await startApp({ DESIGNER_SUBSCRIPTION_REQUIRED: 'false' })));
after(() => env.close());

describe('marketplace access rules', () => {
  it('runs a full brief → proposal → accept flow with ownership checks', async () => {
    const ops = await admin(env);
    const A = await retailer(env, 'owner');
    const B = await retailer(env, 'other');
    const D1 = await designer(env, 'd1', { approve: ops });
    const D2 = await designer(env, 'd2', { approve: ops });
    const unverified = await designer(env, 'd3');

    assert.equal((await new Client(env.api).post('/users', { email: 'x@y.z', displayName: 'x', role: 'admin' })).status, 404, 'open user creation removed');
    assert.equal((await D1.post('/shops', { name: 'x', shopType: 'y' })).status, 403);

    const shop = (await A.post('/shops', { name: 'Bottega', shopType: 'Grocer', address: '12 Secret Lane', areaSqm: 120 })).data;
    assert.equal((await B.get(`/shops/${shop.id}`)).status, 404);
    assert.equal((await B.put(`/shops/${shop.id}/products`, [])).status, 404);
    assert.equal((await B.post('/briefs', { shopId: shop.id, title: 'x', spaceConfig: SPACE_CONFIG })).status, 404);

    const draft = (await A.post('/briefs', { shopId: shop.id, title: 'Draft', spaceConfig: SPACE_CONFIG })).data;
    assert.equal(draft.status, 'draft');
    assert.equal((await D1.get(`/briefs/${draft.id}`)).status, 404, 'drafts are private');

    const { brief } = await openBrief(env, A);
    assert.equal((await unverified.get('/briefs')).status, 403);
    assert.ok((await D1.get('/briefs')).data.some((b: any) => b.id === brief.id));
    const seen = (await D1.get(`/briefs/${brief.id}`)).data;
    assert.equal(seen.products.length, 16);
    assert.equal(seen.address, undefined, 'address hidden from designers');
    assert.equal((await D1.patch(`/briefs/${brief.id}`, { title: 'hacked' })).status, 403);
    assert.ok((await D1.get(`/briefs/${brief.id}/design-draft`)).data.layout.fixtures.length > 0);

    assert.equal((await A.post(`/briefs/${brief.id}/proposals`, { summary: 'x' })).status, 403);
    const p1 = (await D1.post(`/briefs/${brief.id}/proposals`, { summary: 'Wine island', quoteUsd: 4000, designerId: D2.id })).data;
    assert.equal(p1.designer_id, D1.id, 'designer comes from the session, not the body');
    assert.equal((await D1.post(`/briefs/${brief.id}/proposals`, { summary: 'again' })).status, 409);
    assert.equal((await D1.put(`/proposals/${p1.id}`, { summary: 'v2', quoteUsd: 4500 })).data.summary, 'v2');
    const p2 = (await D2.post(`/briefs/${brief.id}/proposals`, { summary: 'Alt' })).data;

    assert.equal((await D2.get(`/proposals/${p1.id}`)).status, 404, "designers can't read rival proposals");
    assert.equal((await D2.get(`/briefs/${brief.id}/proposals`)).data.length, 1);
    assert.equal((await A.get(`/briefs/${brief.id}/proposals`)).data.length, 2);
    assert.equal((await D1.post(`/proposals/${p1.id}/accept`)).status, 403);
    assert.equal((await B.post(`/proposals/${p1.id}/accept`)).status, 404);

    const review = (await A.get(`/proposals/${p1.id}`)).data;
    assert.ok(review.layout && review.costs && review.products.length === 16);
    assert.equal(review.designer_email, undefined);

    assert.equal((await A.post(`/proposals/${p1.id}/accept`)).status, 200);
    assert.equal((await D2.get(`/proposals/${p2.id}`)).data.status, 'rejected', 'rivals declined automatically');
    assert.equal((await D1.get(`/briefs/${brief.id}`)).data.address, '12 Secret Lane', 'winner sees the address');
    assert.equal((await D2.get(`/briefs/${brief.id}`)).data.address, undefined);
    assert.equal((await D1.put(`/proposals/${p1.id}`, { summary: 'v3' })).status, 409);
    assert.equal((await A.patch(`/briefs/${brief.id}/status`, { status: 'open' })).status, 409);
    assert.ok(env.outbox.some((m) => m.to === D1.email && /accepted/.test(m.subject)));
  });

  it('rejects invalid layouts and lets designers withdraw', async () => {
    const ops = await admin(env);
    const A = await retailer(env);
    const D = await designer(env, 'w', { approve: ops });
    const { brief } = await openBrief(env, A);
    const draft = (await D.get(`/briefs/${brief.id}/design-draft`)).data;
    const bad = structuredClone(draft.layout);
    bad.fixtures[0].x = 98;
    bad.fixtures[0].w = 10;
    assert.equal((await D.post(`/briefs/${brief.id}/proposals`, { summary: 'x', layout: bad })).status, 400);
    assert.equal((await D.post(`/briefs/${brief.id}/proposals`, { summary: 'x', merchandising: draft.merchandising })).status, 400);
    const p = (await D.post(`/briefs/${brief.id}/proposals`, { summary: 'ok', layout: draft.layout, merchandising: draft.merchandising, retailOptions: { electronicShelfLabels: true } })).data;
    assert.ok(p.device_plan.bomItems.some((b: any) => b.sku === 'ESL-EINK-29'));
    assert.equal((await D.post(`/proposals/${p.id}/withdraw`)).status, 200);
    assert.equal((await A.get(`/briefs/${brief.id}/proposals`)).data.length, 0, 'withdrawn proposals are hidden from the retailer');
  });
});
