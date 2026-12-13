/**
 * In-memory fixed-window limiter. It only protects a single Worker isolate, so it
 * is a cheap first layer: Cloudflare WAF rate-limiting rules are the real one
 * (documented in docs/SECURITY.md). Never used as an authorisation decision.
 */
interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_KEYS = 10_000;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function checkRateLimit(key: string, limit: number, windowSeconds: number, now = Date.now()): RateLimitResult {
  if (limit <= 0) return { allowed: true, remaining: limit, retryAfterSeconds: 0 };
  const current = buckets.get(key);
  const windowMs = windowSeconds * 1000;

  if (!current || current.resetAt <= now) {
    if (buckets.size >= MAX_KEYS) buckets.clear();
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: 0 };
  }

  if (current.count >= limit) {
    return { allowed: false, remaining: 0, retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
  }

  current.count += 1;
  return { allowed: true, remaining: limit - current.count, retryAfterSeconds: 0 };
}

export function resetRateLimits(): void {
  buckets.clear();
}
