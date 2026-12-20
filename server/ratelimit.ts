import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
import { tooManyRequests } from './errors.ts';

type LimitBucket = 'grade' | 'plagiarism' | 'sitemap';

const LIMITS: Record<LimitBucket, { max: number; windowMs: number; windowLabel: '60 s' }> = {
  grade: { max: 12, windowMs: 60_000, windowLabel: '60 s' },
  plagiarism: { max: 12, windowMs: 60_000, windowLabel: '60 s' },
  sitemap: { max: 20, windowMs: 60_000, windowLabel: '60 s' },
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
      upstashRedis = new Redis({ url, token });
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

// In-memory sliding-window fallback when Upstash Redis env vars are not configured
const memoryWindows = new Map<string, number[]>();

export function extractClientIp(
  headers: Record<string, string | string[] | undefined>,
  fallbackIp?: string,
): string {
  const fwd = headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  if (Array.isArray(fwd) && fwd[0]) {
    return fwd[0].split(',')[0].trim();
  }
  const realIp = headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return fallbackIp || 'unknown-client';
}

export async function enforceRateLimit(
  bucket: LimitBucket,
  clientIp: string,
): Promise<{ remaining: number; limit: number; resetMs: number }> {
  const cfg = LIMITS[bucket];
  const key = `${bucket}:${clientIp}`;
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
      // If Upstash transiently fails, fall through to in-memory limiter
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

  // Periodic lightweight cleanup to keep map bounded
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
