import { expect, test } from '@playwright/test';
import { nav, signUpRetailer, unique } from './helpers';

// A retailer adds an AI hub, copies its one-time token, and sees the hub come
// online when the edge-agent enrolls with it (simulated here with the same
// API calls the agent makes).

test('retailer connects an AI hub with a one-time token', async ({ page, request }) => {
  await signUpRetailer(page, unique('hub-retailer'), 'Sam Lee');
  await nav(page, 'My shops');
  await page.getByLabel('Shop name').fill('Corner Café');
  await page.getByLabel('Type of shop').selectOption('Café');
  await page.getByLabel('Floor area (m²)').fill('60');
  await page.getByRole('button', { name: 'Save shop' }).click();

  const hubs = page.getByRole('region', { name: 'AI hub' });
  await hubs.getByRole('button', { name: 'Add hub' }).click();
  await hubs.getByLabel('Hub name').fill('Back office Mac mini');
  await hubs.getByRole('button', { name: 'Create enrollment token' }).click();

  const snippet = await hubs.locator('pre').innerText();
  const token = snippet.match(/ENROLLMENT_TOKEN=(sdhe_\S+)/)![1];
  expect(snippet).toContain('PLATFORM_URL=http://localhost:3100');
  await expect(hubs.getByText('Waiting for hub')).toBeVisible();
  await page.screenshot({ path: 'e2e-results/hub-token.png', fullPage: true });

  // What the edge-agent does on the hub.
  const enrolled = await request.post('/api/edge/enroll', { data: { enrollmentToken: token, agentVersion: '0.1.0', hostname: 'macmini' } });
  expect(enrolled.status()).toBe(201);
  const { hubCredential } = await enrolled.json();
  const beat = await request.post('/api/edge/heartbeat', { headers: { Authorization: `Bearer ${hubCredential}` }, data: {} });
  expect(beat.status()).toBe(200);
  expect((await request.post('/api/edge/enroll', { data: { enrollmentToken: token, agentVersion: '0.1.0' } })).status()).toBe(401);

  await hubs.getByRole('button', { name: 'Done' }).click();
  await page.reload();
  await nav(page, 'My shops');
  await expect(page.getByRole('region', { name: 'AI hub' }).getByText('Online')).toBeVisible();
  await expect(page.getByText(/macmini · agent 0\.1\.0 · last seen just now/)).toBeVisible();
  await expect(page.getByText('Its setup arrives here once you accept a design.')).toBeVisible();
  await page.screenshot({ path: 'e2e-results/hub-online.png', fullPage: true });
});
