import { HttpError } from '../validate';

// In-memory fixed-window limiter. Good enough for a single API instance;
// move to Postgres or Redis before running several replicas.

const buckets = new Map<string, { count: number; resetAt: number }>();

// Automated tests create many accounts from one address; they raise limits with
// RATE_LIMIT_SCALE (e.g. 100). Never set it in production.
const SCALE = Math.max(1, Number(process.env.RATE_LIMIT_SCALE ?? 1));

export function rateLimit(key: string, maxPerWindow: number, windowMs: number) {
  const max = maxPerWindow * SCALE;
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  bucket.count += 1;
  if (bucket.count > max) {
    const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
    throw new HttpError(429, `Too many attempts. Try again in ${retryAfter} seconds.`);
  }
}

setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key);
}, 60_000).unref();
