import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { admin, Client, designer, openBrief, PNG, retailer, sleep, SPACE_CONFIG, startApp, WEBM, type TestEnv } from './helpers';

let env: TestEnv;
before(async () => (env = await startApp({ DESIGNER_SUBSCRIPTION_REQUIRED: 'false' })));
after(() => env.close());

const json = async (r: Response) => (await r.json()) as any;

describe('uploads', () => {
  it('checks content, ownership and who can download', async () => {
    const A = await retailer(env);
    const B = await retailer(env);
    const shop = (await A.post('/shops', { name: 'Files', shopType: 'Café' })).data;
    assert.equal((await A.upload(`kind=photo&shopId=${shop.id}`, PNG, false)).status, 400, 'upload header required');
    assert.equal((await A.upload(`kind=photo&shopId=${shop.id}`, Buffer.from('<html><script>x</script>'))).status, 415);
    assert.equal((await A.upload(`kind=photo&shopId=${shop.id}`, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).status, 415);
    assert.equal((await A.upload(`kind=photo&shopId=${shop.id}`, Buffer.from('%PDF-1.4'))).status, 415, 'no PDFs as photos');
    assert.equal((await B.upload(`kind=photo&shopId=${shop.id}`, PNG)).status, 404);

    const plan = await json(await A.upload(`kind=floorplan&shopId=${shop.id}&name=plan.png`, PNG));
    const got = await A.raw('GET', plan.url.replace('/api', ''));
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'image/png');
    assert.match(got.headers.get('content-security-policy') ?? '', /sandbox/);
    assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await new Client(env.api).raw('GET', plan.url.replace('/api', ''))).status, 401);
    assert.equal((await B.raw('GET', plan.url.replace('/api', ''))).status, 404);

    const withPlan = (url: string | null) => ({ ...SPACE_CONFIG, dimensions: { ...SPACE_CONFIG.dimensions, floorplanImageUrl: url } });
    assert.equal((await A.post('/briefs', { shopId: shop.id, title: 't', spaceConfig: withPlan('data:image/png;base64,AA') })).status, 400);
    const bShop = (await B.post('/shops', { name: 'B', shopType: 'Café' })).data;
    const bPlan = await json(await B.upload(`kind=floorplan&shopId=${bShop.id}`, PNG));
    assert.equal((await A.post('/briefs', { shopId: shop.id, title: 't', spaceConfig: withPlan(bPlan.url) })).status, 400);
    const brief = (await A.post('/briefs', { shopId: shop.id, title: 't', spaceConfig: withPlan(plan.url), publish: true })).data;
    assert.equal(brief.space_config.dimensions.floorplanImageUrl, plan.url);
  });
});

describe('notes thread', () => {
  it('is private per designer, tracks unread and emails once per batch', async () => {
    const ops = await admin(env);
    const A = await retailer(env);
    const D = await designer(env, 'chat', { approve: ops });
    const E = await designer(env, 'other', { approve: ops });
    const B = await retailer(env);
    const { brief } = await openBrief(env, A);

    const before = env.outbox.filter((m) => m.to === A.email).length;
    assert.equal((await D.post(`/briefs/${brief.id}/notes`, { body: 'Is the back wall load-bearing?' })).status, 201);
    assert.equal((await D.post(`/briefs/${brief.id}/notes`, { body: 'And the ceiling?' })).status, 201);
    await sleep(100);
    assert.equal(env.outbox.filter((m) => m.to === A.email).length, before + 1, 'one email per batch of unread messages');

    const threads = (await A.get(`/briefs/${brief.id}/threads`)).data;
    assert.equal(threads[0].designer_id, D.id);
    assert.equal(threads[0].unread, 2);
    assert.equal((await A.get('/notes/unread')).data.unread, 2);
    assert.equal((await A.get(`/briefs/${brief.id}/notes?designerId=${D.id}`)).data.length, 2);
    assert.equal((await A.get('/notes/unread')).data.unread, 0, 'reading clears unread');
    assert.equal((await A.post(`/briefs/${brief.id}/notes`, { body: 'x' })).status, 400, 'retailer must name the designer');
    await A.post(`/briefs/${brief.id}/notes`, { designerId: D.id, body: 'No, and yes.' });
    assert.equal((await D.get(`/briefs/${brief.id}/notes`)).data.at(-1).body, 'No, and yes.');
    assert.deepEqual((await E.get(`/briefs/${brief.id}/notes?designerId=${D.id}`)).data, [], 'other designers only see their own thread');
    assert.equal((await B.get(`/briefs/${brief.id}/notes?designerId=${D.id}`)).status, 404);
    assert.equal((await D.post(`/briefs/${brief.id}/notes`, { body: '  ' })).status, 400);
  });

  it('attachments are only readable by the two people in the thread', async () => {
    const ops = await admin(env);
    const A = await retailer(env);
    const D = await designer(env, 'att', { approve: ops });
    const E = await designer(env, 'nosy', { approve: ops });
    const { brief } = await openBrief(env, A);
    const att = await json(await D.upload(`kind=attachment&briefId=${brief.id}&name=sketch.png`, PNG));
    assert.equal((await A.raw('GET', att.url.replace('/api', ''))).status, 404, 'not visible until posted');
    assert.equal((await D.post(`/briefs/${brief.id}/notes`, { body: 'Sketch', fileId: att.id })).status, 201);
    assert.equal((await A.raw('GET', att.url.replace('/api', ''))).status, 200);
    assert.equal((await E.raw('GET', att.url.replace('/api', ''))).status, 404);
    assert.equal((await D.post(`/briefs/${brief.id}/notes`, { fileId: att.id })).status, 400, 'no reuse');
  });

  it('voice notes are transcribed in the background', async () => {
    const ops = await admin(env);
    const A = await retailer(env);
    const D = await designer(env, 'voice', { approve: ops });
    const { brief } = await openBrief(env, A);
    assert.equal((await D.upload(`kind=voice&briefId=${brief.id}`, Buffer.from('hello'))).status, 415);
    const voice = await json(await D.upload(`kind=voice&briefId=${brief.id}`, WEBM));
    const note = (await D.post(`/briefs/${brief.id}/notes`, { audioFileId: voice.id, audioSeconds: 4.2 })).data;
    assert.equal(note.transcript_status, 'pending');
    let last: any;
    for (let i = 0; i < 40; i++) {
      last = (await D.get(`/briefs/${brief.id}/notes`)).data.at(-1);
      if (last.transcript_status === 'done') break;
      await sleep(100);
    }
    assert.equal(last.transcript, 'The morning queue blocks the bean shelf.');
    const audio = await A.raw('GET', last.audioUrl.replace('/api', ''));
    assert.equal(audio.headers.get('content-type'), 'audio/webm');
  });
});
