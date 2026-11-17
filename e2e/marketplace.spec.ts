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

  await test.step('admin sees both people with usage', async () => {
    await A.getByRole('tab', { name: 'Users' }).click();
    await A.getByLabel('Search users').fill(retailerEmail);
    await expect(A.getByText('1 shops · 1 briefs')).toBeVisible();
    await A.getByLabel('Search users').fill(designerEmail);
    await expect(A.getByText('1 proposals · 1 won')).toBeVisible();
  });

});
