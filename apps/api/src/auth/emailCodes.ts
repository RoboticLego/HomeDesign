import { query } from '../db';
import { sendMail } from '../mailer';
import { HttpError } from '../validate';
import { numericCode, safeEqual, sha256 } from './crypto';

const CODE_MINUTES = 15;
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_S = 60;

/** Sends (or re-sends) the email-confirmation code for a new account. */
export async function sendEmailVerification(userId: string, email: string, { force = false } = {}) {
  if (!force) {
    const { rows } = await query(
      `SELECT extract(epoch FROM now() - sent_at)::int AS age FROM email_verifications WHERE user_id = $1`,
      [userId]
    );
    if (rows[0] && rows[0].age < RESEND_COOLDOWN_S) {
      throw new HttpError(429, `Please wait ${RESEND_COOLDOWN_S - rows[0].age} seconds before requesting another code.`);
    }
  }
  const code = numericCode();
  await query(
    `INSERT INTO email_verifications (user_id, code_hash, expires_at)
     VALUES ($1, $2, now() + make_interval(mins => $3))
     ON CONFLICT (user_id) DO UPDATE
       SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, attempts = 0, sent_at = now()`,
    [userId, sha256(code), CODE_MINUTES]
  );
  await sendMail(
    email,
    `Your ShopDesign confirmation code: ${code}`,
    `Your ShopDesign confirmation code is ${code}\n\nIt expires in ${CODE_MINUTES} minutes. If you didn't create an account, ignore this email.`
  );
}

export async function confirmEmailCode(userId: string, code: string) {
  const { rows } = await query(
    `UPDATE email_verifications SET attempts = attempts + 1
      WHERE user_id = $1 RETURNING code_hash, attempts, expires_at > now() AS live`,
    [userId]
  );
  const row = rows[0];
  if (!row || !row.live) throw new HttpError(400, 'This code has expired. Request a new one.');
  if (row.attempts > MAX_ATTEMPTS) throw new HttpError(429, 'Too many wrong codes. Request a new one.');
  if (!safeEqual(row.code_hash, sha256(code.trim()))) throw new HttpError(400, 'That code is not correct.');

  await query(`DELETE FROM email_verifications WHERE user_id = $1`, [userId]);
  await query(`UPDATE users SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1`, [userId]);
  await query(
    `INSERT INTO verification_checks (user_id, check_type, status, summary)
     VALUES ($1, 'email', 'passed', 'Email address confirmed with a one-time code')`,
    [userId]
  );
}

export function maskEmail(email: string) {
  const [local, domain] = email.split('@');
  return `${local.slice(0, 1)}${'*'.repeat(Math.max(1, Math.min(local.length - 1, 6)))}@${domain}`;
}
