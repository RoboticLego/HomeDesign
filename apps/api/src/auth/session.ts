import type { NextFunction, Request, Response } from 'express';
import { query } from '../db';
import { HttpError } from '../validate';
import { randomToken, sha256 } from './crypto';

export const SESSION_COOKIE = 'sd_session';
const SESSION_DAYS = 14;

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  role: 'retailer' | 'designer' | 'admin';
  emailVerified: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
      sessionId?: string;
    }
  }
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of header?.split(';') ?? []) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* ignore malformed cookie */
    }
  }
  return out;
}

function cookieAttrs(maxAgeSeconds: number) {
  // Follow the public URL, not NODE_ENV: the Docker image is "production" even on http://localhost.
  const secure = process.env.APP_URL?.startsWith('https:') ?? false;
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

export async function startSession(req: Request, res: Response, userId: string) {
  const token = randomToken();
  await query(
    `INSERT INTO sessions (user_id, token_hash, expires_at, user_agent, ip)
     VALUES ($1, $2, now() + make_interval(days => $3), $4, $5)`,
    [userId, sha256(token), SESSION_DAYS, req.get('user-agent')?.slice(0, 300) ?? null, req.ip ?? null]
  );
  res.append('Set-Cookie', `${SESSION_COOKIE}=${token}; ${cookieAttrs(SESSION_DAYS * 86400)}`);
}

export async function endSession(req: Request, res: Response) {
  if (req.sessionId) await query(`DELETE FROM sessions WHERE id = $1`, [req.sessionId]);
  res.append('Set-Cookie', `${SESSION_COOKIE}=; ${cookieAttrs(0)}`);
}

export async function endAllSessions(userId: string) {
  await query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
}

/** Attaches req.user when a valid session cookie is present. Never rejects. */
export async function loadSession(req: Request, _res: Response, next: NextFunction) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (token) {
    const { rows } = await query(
      `UPDATE sessions s SET last_seen_at = now()
         FROM users u
        WHERE s.token_hash = $1 AND s.expires_at > now() AND u.id = s.user_id AND u.suspended_at IS NULL
        RETURNING s.id AS session_id, u.id, u.email, u.display_name, u.role, u.email_verified_at`,
      [sha256(token)]
    );
    const r = rows[0];
    if (r) {
      req.sessionId = r.session_id;
      req.user = {
        id: r.id,
        email: r.email,
        displayName: r.display_name,
        role: r.role,
        emailVerified: r.email_verified_at != null,
      };
    }
  }
  next();
}

/**
 * Cookies are sent automatically by browsers, so state-changing requests must
 * carry a JSON body (or no body): a cross-site HTML form cannot produce one
 * without a CORS preflight, which we never grant.
 */
export function csrfGuard(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  // Raw file uploads must carry a custom header: browsers only send one from
  // another site after a CORS preflight, which we never approve.
  if (req.path === '/files' && req.method === 'POST') {
    return next(req.get('x-shopdesign-upload') === '1' ? undefined : new HttpError(400, 'Missing upload header'));
  }
  const hasBody = Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding'];
  if (hasBody && !req.is('application/json')) {
    return next(new HttpError(415, 'Requests must be sent as application/json'));
  }
  next();
}

export function requireUser(req: Request): SessionUser {
  if (!req.user) throw new HttpError(401, 'Please log in');
  return req.user;
}

export function requireVerifiedUser(req: Request): SessionUser {
  const user = requireUser(req);
  if (!user.emailVerified) throw new HttpError(403, 'Please confirm your email address first');
  return user;
}

export function requireRole(req: Request, ...roles: SessionUser['role'][]): SessionUser {
  const user = requireVerifiedUser(req);
  if (!roles.includes(user.role)) throw new HttpError(403, 'Not allowed for your account type');
  return user;
}
