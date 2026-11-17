// Promote an existing, email-confirmed account to admin:
//   npm run promote-admin -w @shopdesign/api -- someone@example.com
// In Docker:
//   docker compose exec api node dist/admin-cli.js someone@example.com
import { pool } from './db';

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error('Usage: promote-admin <email>');
  process.exit(1);
}
const { rows } = await pool.query(
  `UPDATE users SET role = 'admin' WHERE lower(email) = $1 AND email_verified_at IS NOT NULL RETURNING id`,
  [email]
);
console.log(rows[0] ? `${email} is now an admin.` : `No confirmed account found for ${email}. Sign up and confirm the email first.`);
await pool.end();
process.exit(rows[0] ? 0 : 1);
