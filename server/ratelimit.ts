import crypto from 'node:crypto';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
import { tooManyRequests } from './errors.ts';

type LimitBucket =
  | 'grade'
  | 'render'
  | 'screenshots'
  | 'plagiarism'
  | 'sitemap'
  | 'competitors'
  | 'auth'
  | 'admin';

const LIMITS: Record<LimitBucket, { max: number; windowMs: number; windowLabel: '60 s' }> = {
  grade: { max: 12, windowMs: 60_000, windowLabel: '60 s' },
  render: { max: 8, windowMs: 60_000, windowLabel: '60 s' },
  screenshots: { max: 6, windowMs: 60_000, windowLabel: '60 s' },
  plagiarism: { max: 12, windowMs: 60_000, windowLabel: '60 s' },
  sitemap: { max: 20, windowMs: 60_000, windowLabel: '60 s' },
  competitors: { max: 10, windowMs: 60_000, windowLabel: '60 s' },
  auth: { max: 15, windowMs: 60_000, windowLabel: '60 s' },
  admin: { max: 30, windowMs: 60_000, windowLabel: '60 s' },
};

const upstashLimiters = new Map<LimitBucket, Ratelimit>();
let upstashClientChecked = false;
let upstashRedis: Redis | null = null;

function getUpstashLimiter(bucket: LimitBucket): Ratelimit | null {
  if (!upstashClientChecked) {
    upstashClientChecked = true;
    const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
    const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
    if (url && token) {
      try {
        upstashRedis = new Redis({ url, token });
      } catch (err) {
        console.warn(
          '[ratelimit] Invalid Upstash config, using in-memory fallback:',
          err instanceof Error ? err.message : String(err),
        );
        upstashRedis = null;
      }
    }
  }
  if (!upstashRedis) return null;

  if (!upstashLimiters.has(bucket)) {
    const cfg = LIMITS[bucket];
    upstashLimiters.set(
      bucket,
      new Ratelimit({
        redis: upstashRedis,
        limiter: Ratelimit.slidingWindow(cfg.max, cfg.windowLabel),
        prefix: `pagelens:rl:${bucket}`,
      }),
    );
  }
  return upstashLimiters.get(bucket)!;
}

const memoryWindows = new Map<string, number[]>();

function isBehindTrustedProxy(): boolean {
  return process.env.TRUSTED_PROXY === 'true' || process.env.VERCEL === '1';
}

function hashClientKey(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

function readHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | null {
  const value = headers[name];
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (Array.isArray(value) && value[0]?.trim()) return value[0].trim();
  return null;
}

/**
 * Only reads forwarded client IP headers when running behind an explicitly
 * trusted reverse proxy (TRUSTED_PROXY=true or Vercel). Otherwise falls back
 * to the socket remote address so spoofed X-Forwarded-For headers cannot bypass limits.
 */
export function extractClientIp(
  headers: Record<string, string | string[] | undefined>,
  fallbackIp?: string,
): string {
  if (isBehindTrustedProxy()) {
    // Prefer platform-set single-value headers first
    const vercelFwd = readHeader(headers, 'x-vercel-forwarded-for');
    if (vercelFwd) return vercelFwd.split(',')[0].trim();

    const cfIp = readHeader(headers, 'cf-connecting-ip');
    if (cfIp) return cfIp;

    const realIp = readHeader(headers, 'x-real-ip');
    if (realIp) return realIp;

    // On multi-proxy chains, take the rightmost entry added by the trusted edge proxy
    const fwd = readHeader(headers, 'x-forwarded-for');
    if (fwd) {
      const parts = fwd
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length > 0) return parts[parts.length - 1];
    }
  }

  return fallbackIp?.trim() || 'direct-client';
}

export async function enforceRateLimit(
  bucket: LimitBucket,
  clientIp: string,
  scopeKey?: string,
): Promise<{ remaining: number; limit: number; resetMs: number }> {
  const cfg = LIMITS[bucket];
  const hashedSubject = hashClientKey(`${scopeKey || 'anon'}:${clientIp}`);
  const key = `${bucket}:${hashedSubject}`;
  const limiter = getUpstashLimiter(bucket);

  if (limiter) {
    try {
      const result = await limiter.limit(key);
      if (!result.success) {
        const retryAfterSeconds = Math.max(1, Math.ceil((result.reset - Date.now()) / 1000));
        throw tooManyRequests(
          `Rate limit reached for ${bucket} (${cfg.max} requests per minute). Try again in ${retryAfterSeconds}s.`,
          retryAfterSeconds,
        );
      }
      return {
        remaining: result.remaining,
        limit: result.limit,
        resetMs: result.reset,
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AppHttpError') {
        throw err;
      }
    }
  }

  const now = Date.now();
  const windowStart = now - cfg.windowMs;
  const timestamps = (memoryWindows.get(key) || []).filter((ts) => ts > windowStart);

  if (timestamps.length >= cfg.max) {
    const oldest = timestamps[0] || now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + cfg.windowMs - now) / 1000));
    throw tooManyRequests(
      `Rate limit reached for ${bucket} (${cfg.max} requests per minute). Try again in ${retryAfterSeconds}s.`,
      retryAfterSeconds,
    );
  }

  timestamps.push(now);
  memoryWindows.set(key, timestamps);

  if (memoryWindows.size > 2000) {
    for (const [k, vals] of memoryWindows.entries()) {
      const active = vals.filter((ts) => ts > windowStart);
      if (active.length === 0) memoryWindows.delete(k);
      else memoryWindows.set(k, active);
    }
  }

  return {
    remaining: Math.max(0, cfg.max - timestamps.length),
    limit: cfg.max,
    resetMs: now + cfg.windowMs,
  };
}

/** Test-only helper to clear local rate-limit buckets. */
export function _resetRateLimitMemoryForTests(): void {
  memoryWindows.clear();
}
