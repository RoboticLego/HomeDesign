import { Router, type Request } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { pool, query } from '../db';
import { appUrl, sendMail } from '../mailer';
import {
  decrypt,
  encrypt,
  getDummyHash,
  hashPassword,
  normalizeRecoveryCode,
  numericCode,
  randomToken,
  recoveryCode,
  safeEqual,
  sha256,
  verifyPassword,
} from '../auth/crypto';
import { designerStanding } from '../auth/access';
import { googleEnabled } from './google';
import { confirmEmailCode, maskEmail, sendEmailVerification } from '../auth/emailCodes';
import { rateLimit } from '../auth/rateLimit';
import { endAllSessions, endSession, requireUser, requireVerifiedUser, startSession } from '../auth/session';
import { generateTotpSecret, otpauthUrl, verifyTotp } from '../auth/totp';
import { HttpError, parse } from '../validate';

export const auth = Router();

export const Password = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(200)
  .refine((p) => /[a-zA-Z]/.test(p) && /[0-9]/.test(p), 'Use both letters and numbers');
const Email = z.string().trim().toLowerCase().email().max(254);
const Code = z.string().trim().min(6).max(20);

const CHALLENGE_MINUTES = 10;
const CHALLENGE_MAX_ATTEMPTS = 5;
const RESET_MINUTES = 30;

const ip = (req: Request) => req.ip ?? 'unknown';

// ---------------------------------------------------------------- current user

auth.get('/me', async (req, res) => {
  if (!req.user) return void res.json({ user: null });
  const { rows } = await query(
    `SELECT u.id, u.email, u.display_name, u.role, u.phone, u.email_verified_at, u.totp_enabled_at,
            (SELECT count(*)::int FROM recovery_codes r WHERE r.user_id = u.id AND r.used_at IS NULL) AS recovery_codes_left,
            dp.verification_status AS designer_status, u.password_hash IS NOT NULL AS has_password, u.google_sub IS NOT NULL AS google_linked,
            CASE u.role WHEN 'retailer' THEN EXISTS (SELECT 1 FROM retailer_profiles r WHERE r.user_id = u.id)
                        WHEN 'designer' THEN dp.user_id IS NOT NULL ELSE true END AS profile_complete
       FROM users u LEFT JOIN designer_profiles dp ON dp.user_id = u.id
      WHERE u.id = $1`,
    [req.user.id]
  );
  const u = rows[0];
  res.json({
    user: {
      id: u.id,
      email: u.email,
      displayName: u.display_name,
      role: u.role,
      phone: u.phone,
      emailVerified: u.email_verified_at != null,
      totpEnabled: u.totp_enabled_at != null,
      recoveryCodesLeft: u.recovery_codes_left,
      designerStatus: u.designer_status ?? null,
      designerStanding: u.role === 'designer' ? await designerStanding(u.id) : null,
      profileComplete: u.profile_complete,
      hasPassword: u.has_password,
      googleLinked: u.google_linked,
    },
  });
});

auth.get('/providers', (_req, res) => {
  res.json({ google: googleEnabled() });
});

// ---------------------------------------------------------------- email confirmation (after signup)

auth.post('/email/verify', async (req, res) => {
  const user = requireUser(req);
  const { code } = parse(z.object({ code: Code }), req.body);
  rateLimit(`email-verify:${user.id}`, 10, 15 * 60_000);
  await confirmEmailCode(user.id, code);
  res.json({ ok: true });
});

auth.post('/email/resend', async (req, res) => {
  const user = requireUser(req);
  if (user.emailVerified) return void res.json({ ok: true });
  await sendEmailVerification(user.id, user.email);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- login: step 1 password

auth.post('/login', async (req, res) => {
  const { email, password } = parse(z.object({ email: Email, password: z.string().min(1).max(200) }), req.body);
  rateLimit(`login-ip:${ip(req)}`, 30, 15 * 60_000);
  rateLimit(`login-email:${email}`, 8, 15 * 60_000);

  const { rows } = await query(
    `SELECT id, email, password_hash, totp_enabled_at, suspended_at FROM users WHERE lower(email) = $1`,
    [email]
  );
  const user = rows[0];
  const ok = await verifyPassword(password, user?.password_hash ?? (await getDummyHash()));
  if (!user || !user.password_hash || !ok) throw new HttpError(401, 'Email or password is incorrect');
  if (user.suspended_at) throw new HttpError(403, 'This account has been suspended. Contact support.');

  // Password is only the first factor. Every login needs a second one.
  const method: 'totp' | 'email' = user.totp_enabled_at ? 'totp' : 'email';
  const token = randomToken();
  let codeHash: string | null = null;
  if (method === 'email') {
    const code = numericCode();
    codeHash = sha256(code);
    await sendMail(
      user.email,
      `Your ShopDesign login code: ${code}`,
      `Someone (hopefully you) entered your password on ShopDesign.\n\nYour login code is ${code}. It expires in ${CHALLENGE_MINUTES} minutes.\n\nIf this wasn't you, reset your password now: ${appUrl('/forgot-password')}`
    );
  }
  await query(`DELETE FROM login_challenges WHERE user_id = $1`, [user.id]);
  await query(
    `INSERT INTO login_challenges (user_id, token_hash, method, code_hash, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5))`,
    [user.id, sha256(token), method, codeHash, CHALLENGE_MINUTES]
  );
  res.json({ challengeToken: token, method, emailHint: maskEmail(user.email) });
});

// ---------------------------------------------------------------- login: step 2 second factor

auth.post('/login/verify', async (req, res) => {
  const body = parse(z.object({ challengeToken: z.string().min(10).max(100), code: Code }), req.body);
  rateLimit(`login-verify-ip:${ip(req)}`, 30, 15 * 60_000);

  const { rows } = await query(
    `UPDATE login_challenges SET attempts = attempts + 1
      WHERE token_hash = $1 AND expires_at > now()
      RETURNING id, user_id, method, code_hash, attempts`,
    [sha256(body.challengeToken)]
  );
  const ch = rows[0];
  if (!ch) throw new HttpError(400, 'This login has expired. Please enter your password again.');
  if (ch.attempts > CHALLENGE_MAX_ATTEMPTS) {
    await query(`DELETE FROM login_challenges WHERE id = $1`, [ch.id]);
    throw new HttpError(429, 'Too many wrong codes. Please enter your password again.');
  }

  let passed = false;
  if (ch.method === 'email') {
    passed = safeEqual(ch.code_hash, sha256(body.code));
    if (passed) await query(`UPDATE users SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1`, [ch.user_id]);
  } else if (/^\d{6}$/.test(body.code)) {
    passed = await checkTotp(ch.user_id, body.code);
  } else {
    passed = await useRecoveryCode(ch.user_id, body.code);
  }
  if (!passed) throw new HttpError(400, 'That code is not correct.');

  await query(`DELETE FROM login_challenges WHERE id = $1`, [ch.id]);
  await startSession(req, res, ch.user_id);
  res.json({ ok: true });
});

auth.post('/login/resend', async (req, res) => {
  const { challengeToken } = parse(z.object({ challengeToken: z.string().min(10).max(100) }), req.body);
  const { rows } = await query(
    `SELECT c.id, c.method, extract(epoch FROM now() - c.sent_at)::int AS age, u.email
       FROM login_challenges c JOIN users u ON u.id = c.user_id
      WHERE c.token_hash = $1 AND c.expires_at > now()`,
    [sha256(challengeToken)]
  );
  const ch = rows[0];
  if (!ch) throw new HttpError(400, 'This login has expired. Please enter your password again.');
  if (ch.method !== 'email') throw new HttpError(400, 'Use the code from your authenticator app.');
  if (ch.age < 60) throw new HttpError(429, `Please wait ${60 - ch.age} seconds before requesting another code.`);
  const code = numericCode();
  await query(
    `UPDATE login_challenges SET code_hash = $2, sent_at = now(), attempts = 0,
            expires_at = now() + make_interval(mins => $3) WHERE id = $1`,
    [ch.id, sha256(code), CHALLENGE_MINUTES]
  );
  await sendMail(ch.email, `Your ShopDesign login code: ${code}`, `Your login code is ${code}. It expires in ${CHALLENGE_MINUTES} minutes.`);
  res.json({ ok: true });
});

auth.post('/logout', async (req, res) => {
  await endSession(req, res);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- forgot / reset password

const GENERIC_RESET_REPLY = {
  ok: true,
  message: 'If an account exists for that email, we have sent a link to reset the password.',
};

auth.post('/password/forgot', async (req, res) => {
  const { email } = parse(z.object({ email: Email }), req.body);
  rateLimit(`forgot-ip:${ip(req)}`, 10, 60 * 60_000);
  rateLimit(`forgot-email:${email}`, 3, 60 * 60_000);

  const { rows } = await query(`SELECT id, email FROM users WHERE lower(email) = $1`, [email]);
  const user = rows[0];
  // Same reply either way, so this can't be used to find out who has an account.
  if (!user) return void res.json(GENERIC_RESET_REPLY);

  const token = randomToken();
  await query(`DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL`, [user.id]);
  await query(
    `INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))`,
    [user.id, sha256(token), RESET_MINUTES]
  );
  await sendMail(
    user.email,
    'Reset your ShopDesign password',
    `Use this link to choose a new password. It works once and expires in ${RESET_MINUTES} minutes:\n\n${appUrl(`/reset-password?token=${token}`)}\n\nIf you didn't ask for this, you can ignore this email — your password won't change.`
  );
  res.json(GENERIC_RESET_REPLY);
});

auth.post('/password/reset', async (req, res) => {
  const { token, password } = parse(z.object({ token: z.string().min(10).max(100), password: Password }), req.body);
  rateLimit(`reset-ip:${ip(req)}`, 20, 60 * 60_000);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `UPDATE password_resets SET used_at = now()
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
        RETURNING user_id`,
      [sha256(token)]
    );
    if (!rows[0]) throw new HttpError(400, 'This reset link is invalid or has expired. Request a new one.');
    const userId = rows[0].user_id;
    await client.query(`UPDATE users SET password_hash = $2 WHERE id = $1`, [userId, await hashPassword(password)]);
    await client.query(`DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL`, [userId]);
    await client.query(`DELETE FROM login_challenges WHERE user_id = $1`, [userId]);
    await client.query('COMMIT');
    await endAllSessions(userId); // sign out everywhere
    const { rows: u } = await query(`SELECT email FROM users WHERE id = $1`, [userId]);
    await sendMail(u[0].email, 'Your ShopDesign password was changed', 'Your password was just reset and all devices were signed out. If this wasn\'t you, contact support immediately.');
    res.json({ ok: true });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

// ---------------------------------------------------------------- authenticator app (TOTP)

async function checkTotp(userId: string, code: string): Promise<boolean> {
  const { rows } = await query(`SELECT totp_secret_enc, totp_last_step FROM users WHERE id = $1`, [userId]);
  const u = rows[0];
  if (!u?.totp_secret_enc) return false;
  const step = verifyTotp(decrypt(u.totp_secret_enc), code, u.totp_last_step != null ? Number(u.totp_last_step) : null);
  if (step == null) return false;
  // Conditional update: a concurrent request with the same code loses.
  const upd = await query(
    `UPDATE users SET totp_last_step = $2 WHERE id = $1 AND (totp_last_step IS NULL OR totp_last_step < $2)`,
    [userId, step]
  );
  return upd.rowCount === 1;
}

async function useRecoveryCode(userId: string, code: string): Promise<boolean> {
  const { rowCount } = await query(
    `UPDATE recovery_codes SET used_at = now()
      WHERE id = (SELECT id FROM recovery_codes WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL LIMIT 1)`,
    [userId, sha256(normalizeRecoveryCode(code))]
  );
  return rowCount === 1;
}

async function issueRecoveryCodes(userId: string): Promise<string[]> {
  const codes = Array.from({ length: 10 }, recoveryCode);
  await query(`DELETE FROM recovery_codes WHERE user_id = $1`, [userId]);
  await query(
    `INSERT INTO recovery_codes (user_id, code_hash) SELECT $1, unnest($2::text[])`,
    [userId, codes.map((c) => sha256(normalizeRecoveryCode(c)))]
  );
  return codes;
}

auth.post('/totp/setup', async (req, res) => {
  const user = requireVerifiedUser(req);
  const secret = generateTotpSecret();
  await query(`UPDATE users SET totp_pending_enc = $2 WHERE id = $1`, [user.id, encrypt(secret)]);
  const url = otpauthUrl(secret, user.email);
  res.json({ secret, otpauthUrl: url, qrDataUrl: await QRCode.toDataURL(url, { margin: 1, width: 220 }) });
});

auth.post('/totp/enable', async (req, res) => {
  const user = requireVerifiedUser(req);
  const { code } = parse(z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code') }), req.body);
  rateLimit(`totp-enable:${user.id}`, 10, 15 * 60_000);
  const { rows } = await query(`SELECT totp_pending_enc FROM users WHERE id = $1`, [user.id]);
  const pending = rows[0]?.totp_pending_enc;
  if (!pending) throw new HttpError(400, 'Start authenticator setup first.');
  const step = verifyTotp(decrypt(pending), code);
  if (step == null) throw new HttpError(400, 'That code is not correct. Check the time on your phone and try again.');
  await query(
    `UPDATE users SET totp_secret_enc = totp_pending_enc, totp_pending_enc = NULL,
            totp_enabled_at = now(), totp_last_step = $2 WHERE id = $1`,
    [user.id, step]
  );
  const recoveryCodes = await issueRecoveryCodes(user.id);
  await sendMail(user.email, 'Authenticator app turned on', 'Your ShopDesign account now asks for a code from your authenticator app when you log in.');
  res.json({ ok: true, recoveryCodes });
});

// Turning the authenticator off falls back to email codes; it never removes 2FA.
auth.post('/totp/disable', async (req, res) => {
  const user = requireVerifiedUser(req);
  const { password, code } = parse(z.object({ password: z.string().max(200).default(''), code: Code }), req.body);
  rateLimit(`totp-disable:${user.id}`, 5, 15 * 60_000);
  const { rows } = await query(`SELECT password_hash FROM users WHERE id = $1`, [user.id]);
  // Google-only accounts have no password; the authenticator code alone confirms it's them.
  if (rows[0]?.password_hash && !(await verifyPassword(password, rows[0].password_hash))) {
    throw new HttpError(400, 'Password is incorrect');
  }
  const ok = /^\d{6}$/.test(code) ? await checkTotp(user.id, code) : await useRecoveryCode(user.id, code);
  if (!ok) throw new HttpError(400, 'That code is not correct.');
  await query(
    `UPDATE users SET totp_secret_enc = NULL, totp_pending_enc = NULL, totp_enabled_at = NULL, totp_last_step = NULL WHERE id = $1`,
    [user.id]
  );
  await query(`DELETE FROM recovery_codes WHERE user_id = $1`, [user.id]);
  await sendMail(user.email, 'Authenticator app turned off', 'Login codes for your ShopDesign account will now be sent by email.');
  res.json({ ok: true });
});

auth.post('/totp/recovery-codes', async (req, res) => {
  const user = requireVerifiedUser(req);
  const { code } = parse(z.object({ code: z.string().trim().regex(/^\d{6}$/) }), req.body);
  if (!(await checkTotp(user.id, code))) throw new HttpError(400, 'That code is not correct.');
  res.json({ recoveryCodes: await issueRecoveryCodes(user.id) });
});
