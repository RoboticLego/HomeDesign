import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

const LOG = 'e2e-results/api.log';
// Each logged email starts with "[mail:dev] to=<address>"; look for a code inside each one.
const codes = () =>
  readFileSync(LOG, 'utf8')
    .split('[mail:dev] to=')
    .slice(1)
    .map((block) => ({ to: block.split(' ')[0], code: block.match(/code is (\d{6})/)?.[1] }))
    .filter((m): m is { to: string; code: string } => !!m.code);

/** Latest emailed 6-digit code for this address (the API prints emails to its log in development). */
export async function codeFor(email: string): Promise<string> {
  for (let i = 0; i < 100; i++) {
    const hit = codes().reverse().find((c) => c.to === email);
    if (hit) return hit.code;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`No code emailed to ${email}`);
}

export const unique = (tag: string) => `${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@e2e.example`;

export async function signUpRetailer(page: Page, email: string, name: string) {
  await page.goto('/signup');
  await page.getByRole('button', { name: /I run a shop/ }).click();
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Business name').fill(`${name} Ltd`);
  await page.getByLabel('City').fill('London');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Confirmation code').fill(await codeFor(email));
  await page.getByRole('button', { name: 'Confirm email' }).click();
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
}

export async function signUpDesigner(page: Page, email: string, name: string) {
  await page.goto('/signup');
  await page.getByRole('button', { name: /I'm a designer/ }).click();
  await page.getByLabel('Full legal name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Years of experience').fill('8');
  await page.getByLabel('Country').selectOption('US');
  await page.getByLabel('City').fill('Austin');
  await page.getByLabel('Portfolio link 1').fill('behance.net/e2e');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: /Create account/ }).click();
  await page.getByLabel('Confirmation code').fill(await codeFor(email));
  await page.getByRole('button', { name: 'Confirm email' }).click();
  await page.getByRole('button', { name: /Run checks and submit/ }).click();
  await expect(page.getByText(/with our review team/)).toBeVisible();
}

/** Promotes an account with the same CLI an operator would use. */
export function promoteAdmin(email: string) {
  execSync(`npx tsx src/admin-cli.ts ${email}`, { cwd: 'apps/api', env: process.env, stdio: 'pipe' });
}

export const nav = (page: Page, name: string | RegExp) =>
  page.getByRole('navigation', { name: 'Primary Navigation' }).getByRole('button', { name }).click();
