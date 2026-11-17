import { Router } from 'express';
import { z } from 'zod';
import { pool, query } from '../db';
import { hashPassword, randomToken } from '../auth/crypto';
import { sendEmailVerification } from '../auth/emailCodes';
import { rateLimit } from '../auth/rateLimit';
import { requireRole, requireVerifiedUser, startSession } from '../auth/session';
import {
  checkCompaniesHouse,
  checkDomainDns,
  checkEmailDomain,
  checkVies,
  domainRecordValue,
  EU_VAT_COUNTRIES,
  type CheckResult,
} from '../verification/checks';
import { HttpError, parse } from '../validate';
import { Password } from './auth';

export const signup = Router();

const Country = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Use a 2-letter country code');
const Url = z
  .string()
  .trim()
  .max(300)
  .transform((s) => (/^https?:\/\//i.test(s) ? s : `https://${s}`))
  .pipe(z.string().url('Enter a valid web address'));
const OptionalUrl = z.union([z.literal('').transform(() => undefined), Url]).optional();
const Text = (max = 120) => z.string().trim().min(1).max(max);
const OptionalText = (max = 120) => z.string().trim().max(max).optional().transform((s) => s || undefined);

const Account = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: Password,
  displayName: Text(80),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number').optional().or(z.literal('').transform(() => undefined)),
  acceptTerms: z.literal(true, { errorMap: () => ({ message: 'You must accept the terms' }) }),
});

const RetailerProfile = z.object({
  businessName: Text(),
  businessType: Text(60),
  website: OptionalUrl,
  city: Text(80),
  country: Country,
});
const RetailerSignup = Account.merge(RetailerProfile);

const DesignerProfile = z.object({
  legalName: Text(),
  studioName: OptionalText(),
  city: Text(80),
  country: Country,
  website: OptionalUrl,
  portfolioUrls: z.array(Url).min(1, 'Add at least one portfolio link').max(5),
  yearsExperience: z.number().int().min(0).max(60),
  specialties: z.array(Text(40)).max(10).default([]),
  registrationNumber: OptionalText(30),
  professionalBody: OptionalText(80),
  membershipNumber: OptionalText(40),
});
const DesignerSignup = Account.merge(DesignerProfile);

function registryFor(country: string): 'uk_companies_house' | 'eu_vies' | 'none' {
  if (country === 'GB') return 'uk_companies_house';
  if ((EU_VAT_COUNTRIES as readonly string[]).includes(country)) return 'eu_vies';
  return 'none';
}

async function createAccount(
  role: 'retailer' | 'designer',
  a: z.infer<typeof Account>,
  insertProfile: (client: import('pg').PoolClient, userId: string) => Promise<void>
): Promise<string> {
  const passwordHash = await hashPassword(a.password);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO users (email, display_name, role, password_hash, phone) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [a.email, a.displayName, role, passwordHash, a.phone ?? null]
    );
    await insertProfile(client, rows[0].id);
    await client.query('COMMIT');
    return rows[0].id;
  } catch (err: any) {
    await client.query('ROLLBACK');
    if (err?.code === '23505') throw new HttpError(409, 'An account with this email already exists. Log in or reset your password.');
    throw err;
  } finally {
    client.release();
  }
}

signup.post('/retailer', async (req, res) => {
  rateLimit(`signup-ip:${req.ip}`, 10, 60 * 60_000);
  const b = parse(RetailerSignup, req.body);
  const userId = await createAccount('retailer', b, (c, id) => insertRetailerProfile(c, id, b));
  await sendEmailVerification(userId, b.email, { force: true });
  await startSession(req, res, userId);
  res.status(201).json({ ok: true, next: 'verify_email' });
});

signup.post('/designer', async (req, res) => {
  rateLimit(`signup-ip:${req.ip}`, 10, 60 * 60_000);
  const b = parse(DesignerSignup, req.body);
  requireRegistryNumber(b);
  const userId = await createAccount('designer', b, (c, id) => insertDesignerProfile(c, id, b));
  await sendEmailVerification(userId, b.email, { force: true });
  await startSession(req, res, userId);
  res.status(201).json({ ok: true, next: 'verify_email' });
});


type Client = import('pg').PoolClient;

function requireRegistryNumber(b: z.infer<typeof DesignerProfile>) {
  const registry = registryFor(b.country);
  if (registry !== 'none' && !b.registrationNumber) {
    throw new HttpError(400, 'Invalid request', {
      fieldErrors: { registrationNumber: [registry === 'uk_companies_house' ? 'Enter your Companies House number' : 'Enter your EU VAT number'] },
    });
  }
}

async function insertRetailerProfile(c: Client, id: string, b: z.infer<typeof RetailerProfile>) {
  await c.query(
    `INSERT INTO retailer_profiles (user_id, business_name, business_type, website, city, country) VALUES ($1,$2,$3,$4,$5,$6)`,
    [id, b.businessName, b.businessType, b.website ?? null, b.city, b.country]
  );
}

async function insertDesignerProfile(c: Client, id: string, b: z.infer<typeof DesignerProfile>) {
  await c.query(
    `INSERT INTO designer_profiles
       (user_id, legal_name, studio_name, country, city, website, portfolio_urls, years_experience,
        specialties, registry, registration_number, professional_body, membership_number, domain_token)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [
      id, b.legalName, b.studioName ?? null, b.country, b.city, b.website ?? null, b.portfolioUrls,
      b.yearsExperience, b.specialties, registryFor(b.country), b.registrationNumber ?? null,
      b.professionalBody ?? null, b.membershipNumber ?? null, randomToken(18),
    ]
  );
}

// Accounts created with Google have no profile yet; this completes it.
const ProfileTerms = z.object({ acceptTerms: z.literal(true, { errorMap: () => ({ message: 'You must accept the terms' }) }) });

signup.post('/retailer/profile', async (req, res) => {
  const user = requireVerifiedUser(req);
  if (user.role !== 'retailer') throw new HttpError(403, 'This account is not a shop account');
  const b = parse(RetailerProfile.merge(ProfileTerms).extend({ phone: z.string().max(20).optional() }), req.body);
  const client = await pool.connect();
  try {
    await insertRetailerProfile(client, user.id, b);
  } catch (err: any) {
    if (err?.code === '23505') throw new HttpError(409, 'Your profile is already complete');
    throw err;
  } finally {
    client.release();
  }
  res.status(201).json({ ok: true });
});

signup.post('/designer/profile', async (req, res) => {
  const user = requireVerifiedUser(req);
  if (user.role !== 'designer') throw new HttpError(403, 'This account is not a designer account');
  const b = parse(DesignerProfile.merge(ProfileTerms), req.body);
  requireRegistryNumber(b);
  const client = await pool.connect();
  try {
    await insertDesignerProfile(client, user.id, b);
    await client.query(`UPDATE users SET display_name = $2 WHERE id = $1`, [user.id, b.legalName]);
  } catch (err: any) {
    if (err?.code === '23505') throw new HttpError(409, 'Your profile is already complete');
    throw err;
  } finally {
    client.release();
  }
  res.status(201).json({ ok: true });
});

// ------------------------------------------------------------------ designer verification

async function designerState(userId: string) {
  const { rows } = await query(
    `SELECT dp.*, u.email FROM designer_profiles dp JOIN users u ON u.id = dp.user_id WHERE dp.user_id = $1`,
    [userId]
  );
  if (!rows[0]) throw new HttpError(404, 'Designer profile not found');
  const checks = await query(
    `SELECT DISTINCT ON (check_type) check_type, status, summary, checked_at
       FROM verification_checks WHERE user_id = $1
      ORDER BY check_type, checked_at DESC`,
    [userId]
  );
  const p = rows[0];
  return {
    status: p.verification_status,
    registry: p.registry,
    website: p.website,
    domainRecord: p.website ? { type: 'TXT', value: domainRecordValue(p.domain_token) } : null,
    submittedAt: p.submitted_at,
    reviewedAt: p.reviewed_at,
    reviewNotes: p.verification_status === 'rejected' ? p.review_notes : null,
    checks: checks.rows,
  };
}

signup.get('/designer/verification', async (req, res) => {
  const user = requireRole(req, 'designer');
  res.json(await designerState(user.id));
});

// Runs the automated checks and puts the application in the review queue.
// Can be re-run (e.g. after adding the DNS record) until an admin decides.
signup.post('/designer/verification/run', async (req, res) => {
  const user = requireRole(req, 'designer');
  rateLimit(`designer-checks:${user.id}`, 6, 60 * 60_000);
  const { rows } = await query(`SELECT * FROM designer_profiles WHERE user_id = $1`, [user.id]);
  const p = rows[0];
  if (!p) throw new HttpError(404, 'Designer profile not found');
  if (p.verification_status === 'approved' || p.verification_status === 'rejected') {
    throw new HttpError(409, `Your application has already been ${p.verification_status}.`);
  }

  const names = [p.studio_name, p.legal_name].filter(Boolean);
  const registryCheck: Promise<CheckResult> =
    p.registry === 'uk_companies_house' ? checkCompaniesHouse(p.registration_number, names)
    : p.registry === 'eu_vies' ? checkVies(p.country, p.registration_number, names)
    : Promise.resolve({ type: 'registry', status: 'skipped', summary: 'No public registry lookup for this country — reviewer checks documents manually' });

  const results = await Promise.all([registryCheck, checkDomainDns(p.website, p.domain_token), Promise.resolve(checkEmailDomain(user.email, p.website))]);
  for (const r of results) {
    await query(
      `INSERT INTO verification_checks (user_id, check_type, status, summary, detail) VALUES ($1,$2,$3,$4,$5)`,
      [user.id, r.type, r.status, r.summary, r.detail ?? {}]
    );
  }
  await query(
    `UPDATE designer_profiles SET verification_status = 'pending_review', submitted_at = coalesce(submitted_at, now())
      WHERE user_id = $1 AND verification_status = 'unverified'`,
    [user.id]
  );
  res.json(await designerState(user.id));
});
