import { createHash, createPublicKey, verify as verifySignature, type JsonWebKey } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { query } from '../db';
import { appUrl, sendMail } from '../mailer';
import { randomToken, sha256 } from '../auth/crypto';
import { rateLimit } from '../auth/rateLimit';
import { startSession } from '../auth/session';
import { parse } from '../validate';

// "Continue with Google" — OpenID Connect authorization-code flow with PKCE.
// The id_token is verified here (signature, issuer, audience, expiry, nonce);
// we never trust profile data passed through the browser.
//
// If the account has an authenticator app turned on, Google sign-in still asks
// for that code, so 2FA can't be bypassed by signing in with Google instead.

export const google = Router();

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
// Overridable for tests; defaults are Google's published endpoints.
const AUTH_URL = process.env.GOOGLE_AUTH_URL ?? 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = process.env.GOOGLE_TOKEN_URL ?? 'https://oauth2.googleapis.com/token';
const JWKS_URL = process.env.GOOGLE_JWKS_URL ?? 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = (process.env.GOOGLE_ISSUER ?? 'https://accounts.google.com,accounts.google.com').split(',');

export const googleEnabled = () => Boolean(CLIENT_ID && CLIENT_SECRET);

const STATE_COOKIE = 'sd_oauth';
const redirectUri = () => appUrl('/api/auth/google/callback');
const b64url = (buf: Buffer) => buf.toString('base64url');

function cookieAttrs(maxAge: number) {
  const secure = process.env.APP_URL?.startsWith('https:') ? '; Secure' : '';
  return `Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function readStateCookie(req: Request): { state: string; nonce: string; verifier: string; role: string | null } | null {
  const raw = req.headers.cookie?.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${STATE_COOKIE}=`))?.slice(STATE_COOKIE.length + 1);
  if (!raw) return null;
  try {
    return JSON.parse(Buffer.from(decodeURIComponent(raw), 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

google.get('/start', (req, res) => {
  if (!googleEnabled()) return void res.redirect(appUrl('/login?error=google-unavailable'));
  rateLimit(`google-start:${req.ip}`, 30, 10 * 60_000);
  const { role } = parse(z.object({ role: z.enum(['retailer', 'designer']).optional() }), req.query);
  const state = randomToken(24);
  const nonce = randomToken(24);
  const verifier = randomToken(48);
  const payload = b64url(Buffer.from(JSON.stringify({ state, nonce, verifier, role: role ?? null })));
  res.setHeader('Set-Cookie', `${STATE_COOKIE}=${payload}; ${cookieAttrs(600)}`);
  const params = new URLSearchParams({
    client_id: CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce,
    code_challenge: b64url(createHash('sha256').update(verifier).digest()),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  res.redirect(`${AUTH_URL}?${params}`);
});

// ---------------------------------------------------------------- id_token verification

let jwksCache: { keys: (JsonWebKey & { kid: string })[]; at: number } | null = null;

async function signingKey(kid: string) {
  const fresh = jwksCache && Date.now() - jwksCache.at < 60 * 60_000;
  if (!fresh || !jwksCache!.keys.some((k) => k.kid === kid)) {
    const r = await fetch(JWKS_URL, { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`JWKS HTTP ${r.status}`);
    jwksCache = { keys: ((await r.json()) as { keys: (JsonWebKey & { kid: string })[] }).keys, at: Date.now() };
  }
  const jwk = jwksCache!.keys.find((k) => k.kid === kid);
  if (!jwk) throw new Error('Unknown signing key');
  return createPublicKey({ key: jwk, format: 'jwk' });
}

interface GoogleClaims {
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
}

export async function verifyIdToken(idToken: string, expectedNonce: string): Promise<GoogleClaims> {
  const [h, p, s] = idToken.split('.');
  if (!h || !p || !s) throw new Error('Malformed id_token');
  const header = JSON.parse(Buffer.from(h, 'base64url').toString());
  if (header.alg !== 'RS256') throw new Error('Unexpected algorithm');
  const ok = verifySignature('RSA-SHA256', Buffer.from(`${h}.${p}`), await signingKey(header.kid), Buffer.from(s, 'base64url'));
  if (!ok) throw new Error('Bad signature');
  const c = JSON.parse(Buffer.from(p, 'base64url').toString());
  const now = Math.floor(Date.now() / 1000);
  if (!ISSUERS.includes(c.iss)) throw new Error('Wrong issuer');
  if (c.aud !== CLIENT_ID) throw new Error('Wrong audience');
  if (typeof c.exp !== 'number' || c.exp < now - 60) throw new Error('Expired');
  if (c.nonce !== expectedNonce) throw new Error('Nonce mismatch');
  if (c.email_verified !== true || typeof c.email !== 'string') throw new Error('Google email not verified');
  return { sub: String(c.sub), email: c.email.toLowerCase(), email_verified: true, name: c.name };
}

// ---------------------------------------------------------------- callback

const fail = (res: Response, code: string) => res.redirect(appUrl(`/login?error=${code}`));
const homeFor = (role: string) => (role === 'retailer' ? '/shops' : role === 'designer' ? '/board' : '/account');

async function profileComplete(userId: string, role: string) {
  if (role === 'admin') return true;
  const table = role === 'retailer' ? 'retailer_profiles' : 'designer_profiles';
  const { rowCount } = await query(`SELECT 1 FROM ${table} WHERE user_id = $1`, [userId]);
  return rowCount === 1;
}

google.get('/callback', async (req, res) => {
  const saved = readStateCookie(req);
  res.append('Set-Cookie', `${STATE_COOKIE}=; ${cookieAttrs(0)}`);
  if (!googleEnabled()) return fail(res, 'google-unavailable');
  if (typeof req.query.error === 'string') return fail(res, 'google-cancelled');
  const code = typeof req.query.code === 'string' ? req.query.code : null;
  if (!saved || !code || req.query.state !== saved.state) return fail(res, 'google-state');

  let claims: GoogleClaims;
  try {
    const tokenRes = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: CLIENT_ID!,
        client_secret: CLIENT_SECRET!,
        redirect_uri: redirectUri(),
        grant_type: 'authorization_code',
        code_verifier: saved.verifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!tokenRes.ok) throw new Error(`token HTTP ${tokenRes.status}`);
    const { id_token } = (await tokenRes.json()) as { id_token?: string };
    if (!id_token) throw new Error('No id_token');
    claims = await verifyIdToken(id_token, saved.nonce);
  } catch (err) {
    console.error('[google] sign-in failed:', (err as Error).message);
    return fail(res, 'google-failed');
  }

  // 1) already linked  2) same verified email → link  3) new account (needs a role)
  let user = (await query(`SELECT id, email, role, totp_enabled_at, suspended_at FROM users WHERE google_sub = $1`, [claims.sub])).rows[0];
  if (!user) {
    const byEmail = (await query(`SELECT id, email, role, totp_enabled_at, google_sub, suspended_at FROM users WHERE lower(email) = $1`, [claims.email])).rows[0];
    if (byEmail && !byEmail.google_sub) {
      await query(`UPDATE users SET google_sub = $2, email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1`, [byEmail.id, claims.sub]);
      sendMail(byEmail.email, 'Google sign-in added to your ShopDesign account', 'You can now sign in to ShopDesign with Google. If this wasn\'t you, reset your password and contact support.').catch(() => {});
      user = byEmail;
    } else if (byEmail) {
      return fail(res, 'google-other-account'); // email belongs to an account linked to a different Google login
    }
  }
  if (!user) {
    if (!saved.role) return void res.redirect(appUrl('/signup?google=no-account'));
    const created = await query(
      `INSERT INTO users (email, display_name, role, google_sub, email_verified_at)
       VALUES ($1, $2, $3, $4, now()) RETURNING id, email, role, totp_enabled_at`,
      [claims.email, (claims.name ?? claims.email.split('@')[0]).slice(0, 80), saved.role, claims.sub]
    );
    user = created.rows[0];
  } else {
    await query(`UPDATE users SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1`, [user.id]);
  }

  if (user.suspended_at) return fail(res, 'account-suspended');

  if (user.totp_enabled_at) {
    // Second factor still required: hand over to the normal login challenge.
    const token = randomToken();
    await query(`DELETE FROM login_challenges WHERE user_id = $1`, [user.id]);
    await query(
      `INSERT INTO login_challenges (user_id, token_hash, method, expires_at) VALUES ($1, $2, 'totp', now() + interval '10 minutes')`,
      [user.id, sha256(token)]
    );
    return void res.redirect(appUrl(`/login?challenge=${token}`));
  }

  await startSession(req, res, user.id);
  res.redirect(appUrl((await profileComplete(user.id, user.role)) ? homeFor(user.role) : '/signup?complete=1'));
});
