import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Client, startApp, unique, type TestEnv } from './helpers';

// Real limits (scale 1) — the other test files raise them.
let env: TestEnv;
before(async () => (env = await startApp({ RATE_LIMIT_SCALE: '1' })));
after(() => env.close());

describe('rate limits', () => {
  it('stops password guessing on one account', async () => {
    const c = new Client(env.api);
    const email = unique('target');
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) statuses.push((await c.post('/auth/login', { email, password: `guess-${i}-aaaa` })).status);
    assert.deepEqual(statuses.slice(0, 8), Array(8).fill(401));
    assert.equal(statuses[8], 429);
  });

  it('limits password-reset emails per address', async () => {
    const c = new Client(env.api);
    const email = unique('reset');
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await c.post('/auth/password/forgot', { email })).status);
    assert.deepEqual(statuses, [200, 200, 200, 429]);
  });
});
