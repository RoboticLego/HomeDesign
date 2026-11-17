import nodemailer from 'nodemailer';
import { HttpError } from './validate';

// SMTP_URL e.g. smtps://user:pass@smtp.example.com:465
// Without it (local dev) emails are printed to the API log instead of sent.

const transport = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : null;

/** MAIL_TRANSPORT=memory (automated tests): messages are kept here instead of sent. */
export const outbox: { to: string; subject: string; text: string }[] = [];
const memory = process.env.MAIL_TRANSPORT === 'memory';
const from = process.env.MAIL_FROM ?? 'ShopDesign <no-reply@localhost>';

// Printing codes and reset links to the log is only acceptable on a local machine.
const appUrlEnv = process.env.APP_URL ?? 'http://localhost:8080';
const logInstead = !transport && /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(appUrlEnv);

if (!transport && !memory) {
  console.warn(
    logInstead
      ? '[mail] SMTP_URL is not set — emails will be printed to this log (local development only)'
      : '[mail] SMTP_URL is not set — signup, login and password-reset emails cannot be sent'
  );
}

export async function sendMail(to: string, subject: string, text: string) {
  if (memory) {
    outbox.push({ to, subject, text });
    return;
  }
  if (!transport) {
    if (!logInstead) throw new HttpError(503, 'Email is not configured on this server. Please contact support.');
    console.log(`[mail:dev] to=${to} subject="${subject}"\n${text}\n[mail:dev] ---`);
    return;
  }
  await transport.sendMail({ from, to, subject, text });
}

export function appUrl(path: string) {
  return new URL(path, process.env.APP_URL ?? 'http://localhost:8080').toString();
}
