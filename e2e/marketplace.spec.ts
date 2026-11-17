import { expect, test } from '@playwright/test';
import { nav, promoteAdmin, signUpDesigner, signUpRetailer, unique } from './helpers';

// One retailer, one designer and an admin complete a project in the browser:
// shop → catalog → brief → designer approval → question in chat → proposal →
// accept → admin sees both people and the money.

test('retailer and designer complete a project; admin oversees it', async ({ browser }) => {
  const ctx = () => browser.newContext({ permissions: ['microphone'] });
  const R = await (await ctx()).newPage();
  const D = await (await ctx()).newPage();
  const A = await (await ctx()).newPage();
  const retailerEmail = unique('retailer');
  const designerEmail = unique('designer');
  const adminEmail = unique('admin');

  await test.step('retailer creates a shop, imports the catalog and publishes a brief', async () => {
    await signUpRetailer(R, retailerEmail, 'Maria Rossi');
    await nav(R, 'My shops');
    await R.getByLabel('Shop name').fill('Bottega Verde');
    await R.getByLabel('Type of shop').selectOption('Speciality grocer');
    await R.getByLabel(/^Street address/).fill('42 Upper Street, London');
    await R.getByLabel('Floor area (m²)').fill('120');
    await R.getByRole('button', { name: 'Save shop' }).click();
    await R.getByRole('button', { name: 'Try sample: grocer' }).click();
    await expect(R.getByText(/Saved 16 products/)).toBeVisible();
    await R.getByRole('button', { name: 'New brief' }).click();
    await R.getByLabel('Goals').fill('Wine sales are flat; we want a destination wine area.');
    await R.getByLabel(/^Budget/).fill('25000');
    await R.getByRole('button', { name: 'Save and publish' }).last().click();
    await expect(R.getByText('Open for proposals').first()).toBeVisible();
  });

  await test.step('designer applies; admin approves in the admin console', async () => {
    await signUpDesigner(D, designerEmail, 'Sam Okafor');
    await nav(D, 'Brief board');
    await expect(D.getByText(/must be verified/)).toBeVisible();

    await signUpRetailer(A, adminEmail, 'Ops Admin');
    promoteAdmin(adminEmail);
    await A.reload();
    await nav(A, 'Admin');
    await A.getByRole('tab', { name: 'Designer review' }).click();
    await A.getByRole('button', { name: /Sam Okafor/ }).click();
    await A.getByRole('button', { name: 'Approve' }).click();
    await expect(A.getByRole('button', { name: /Sam Okafor/ })).toHaveCount(0);
  });

  await test.step('designer asks a question and sends a proposal', async () => {
    await D.reload();
    await nav(D, 'Brief board');
    await D.getByRole('button', { name: /Refit Bottega Verde/ }).first().click();
    await expect(D.getByText('42 Upper Street')).toHaveCount(0); // address stays private
    await D.getByRole('textbox', { name: 'Message' }).fill('Can the wine area use the back wall?');
    await D.getByRole('button', { name: 'Send' }).click();
    await expect(D.getByText('Can the wine area use the back wall?')).toBeVisible();

    await D.getByRole('button', { name: /Design a proposal/ }).click();
    await D.getByRole('button', { name: 'Send proposal' }).click();
    await D.getByLabel('Your pitch to the retailer').fill('A wine island with a tasting table and a chilled cheese wall at the back.');
    await D.getByLabel(/Your design fee/).fill('3500');
    await D.getByRole('button', { name: 'Send to retailer' }).click();
    await expect(D.getByText('Proposal sent')).toBeVisible();
  });

  await test.step('retailer reads the message, reviews and accepts', async () => {
    await R.reload();
    await expect(R.getByLabel(/unread messages/).first()).toBeVisible();
    await nav(R, /My shops/);
    await R.getByRole('button', { name: /Refit Bottega Verde/ }).click();
    await R.getByRole('region', { name: 'Conversations' }).getByRole('button', { name: /Sam Okafor/ }).click();
    await expect(R.getByRole('region', { name: /Chat with/ }).getByText('Can the wine area use the back wall?')).toBeVisible();
    await R.getByRole('textbox', { name: 'Message' }).fill('Yes, the back wall is free.');
    await R.getByRole('button', { name: 'Send' }).click();

    await R.locator('section', { has: R.getByRole('heading', { name: 'Proposals' }) }).getByRole('button', { name: /Sam Okafor/ }).click();
    await expect(R.getByText("The designer's pitch")).toBeVisible();
    await expect(R.getByRole('heading', { name: 'Costed parts list' })).toBeVisible();
    R.once('dialog', (d) => d.accept());
    await R.getByRole('button', { name: 'Accept' }).click();
    await expect(R.getByText(/Accepted\. The designer has been told/)).toBeVisible();
  });

  await test.step('designer sees the result and the address', async () => {
    await nav(D, 'My proposals');
    await expect(D.getByText('Accepted').first()).toBeVisible();
    await D.getByRole('button', { name: /Refit Bottega Verde/ }).click();
    await expect(D.getByRole('region', { name: /Chat with/ }).getByText('Yes, the back wall is free.')).toBeVisible();
  });

  await test.step('retailer connects the hub and installs the nodes', async () => {
    await nav(R, 'My shops');
    const hubs = R.getByRole('region', { name: 'AI hub' });
    await hubs.getByRole('button', { name: 'Add hub' }).click();
    await hubs.getByLabel('Hub name').fill('Back office Mac mini');
    await hubs.getByRole('button', { name: 'Create enrollment token' }).click();
    const token = (await hubs.locator('pre').innerText()).match(/ENROLLMENT_TOKEN=(sdhe_\S+)/)![1];

    // What the edge-agent on the hub does: enroll, download the setup, report nodes.
    const enrolled = await R.request.post('/api/edge/enroll', { data: { enrollmentToken: token, agentVersion: '0.3.0', hostname: 'macmini' } });
    const auth = { Authorization: `Bearer ${(await enrolled.json()).hubCredential}` };
    const bundle = await (await R.request.get('/api/edge/config', { headers: auth })).json();
    expect(bundle.files.some((f: { path: string }) => f.path === 'docker-compose.yml')).toBe(true);
    expect((await R.request.post('/api/edge/config/downloaded', { headers: auth, data: { version: bundle.version } })).status()).toBe(200);

    const install = R.getByRole('region', { name: 'Installation' });
    await R.reload();
    await nav(R, 'My shops');
    await expect(install.getByText(/^0$/)).toBeVisible();
    const first = install.getByRole('row').nth(1);
    const label = (await first.locator('td').first().locator('p').first().innerText()).trim();
    await install.getByRole('checkbox', { name: `${label} flashed` }).check();
    await expect(first.getByText('Flashed', { exact: true })).toBeVisible();

    const design = JSON.parse(bundle.files.find((f: { path: string }) => f.path === '.shopdesign/design.json').content);
    const node = design.nodes.find((n: { label: string }) => n.label === label);
    const now = new Date().toISOString();
    expect((await R.request.post('/api/edge/devices', {
      headers: auth,
      data: {
        nodes: [{ nodeId: node.id, seen: true, online: true, firmwareVersion: '2025.10.3', lastSeenAt: now }],
        summary: { brokerConnected: true, nodesExpected: design.nodes.filter((n: { esphomeConfig: string | null }) => n.esphomeConfig).length, nodesSeen: 1, nodesOnline: 1, unknownNodes: 0, uptimeSeconds: 60 },
      },
    })).status()).toBe(200);
    await R.reload();
    await nav(R, 'My shops');
    await expect(first.getByText('Online', { exact: true })).toBeVisible();
    await expect(first.getByText('2025.10.3')).toBeVisible();
    await expect(install.getByRole('checkbox', { name: `${label} flashed` })).toBeDisabled();
    await expect(install.getByText(/^1$/)).toBeVisible();
    await expect(R.getByText(/1 of \d+ nodes connected to this hub/)).toBeVisible();
    await expect(install.getByText('Mac mini Local AI Hub')).toHaveCount(0);
    await R.screenshot({ path: 'e2e-results/installation.png', fullPage: true });
  });

  await test.step('admin sees both people with usage', async () => {
    await A.getByRole('tab', { name: 'Users' }).click();
    await A.getByLabel('Search users').fill(retailerEmail);
    await expect(A.getByText('1 shops · 1 briefs')).toBeVisible();
    await A.getByLabel('Search users').fill(designerEmail);
    await expect(A.getByText('1 proposals · 1 won')).toBeVisible();
  });

});
