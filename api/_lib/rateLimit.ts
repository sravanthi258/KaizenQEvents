// Bounded in-process sliding-window rate limiter & lightweight bot protection.
// NOTE: In-process limits reset on cold starts and are per serverless instance.
// For distributed multi-region enforcement, plug an Upstash Redis store into `RateLimitStore`
// (no external infrastructure is deployed or required right now).

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sendError } from './http.js';
import { recordMetric } from './telemetry.js';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSeconds: number;
}

export interface RateLimitStore {
  consume(key: string, limit: number, windowMs: number, nowMs?: number): RateLimitResult;
}

const DEFAULT_MAX_BUCKETS = 10_000;

export class MemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxBuckets: number;

  constructor(maxBuckets = DEFAULT_MAX_BUCKETS) {
    this.maxBuckets = maxBuckets;
  }

  consume(key: string, limit: number, windowMs: number, nowMs = Date.now()): RateLimitResult {
    const windowStart = nowMs - windowMs;
    const prev = this.buckets.get(key) || [];
    const active = prev.filter((ts) => ts > windowStart);

    if (active.length >= limit) {
      const oldest = active[0] || nowMs;
      const resetAtMs = oldest + windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000));
      this.buckets.set(key, active);
      return { allowed: false, limit, remaining: 0, resetAtMs, retryAfterSeconds };
    }

    active.push(nowMs);
    if (!this.buckets.has(key) && this.buckets.size >= this.maxBuckets) {
      // Prune oldest bucket to prevent unbounded memory growth under IP-spray attacks
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey !== undefined) this.buckets.delete(oldestKey);
    }
    this.buckets.set(key, active);

    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - active.length),
      resetAtMs: (active[0] || nowMs) + windowMs,
      retryAfterSeconds: 0,
    };
  }

  clear(): void {
    this.buckets.clear();
  }

  get size(): number {
    return this.buckets.size;
  }
}

export const defaultRateLimitStore = new MemoryRateLimitStore();

export function getClientIp(req: VercelRequest): string {
  const xff = req.headers['x-forwarded-for'];
  const raw = Array.isArray(xff) ? xff[0] : xff;
  if (raw && typeof raw === 'string') {
    const first = raw.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim().slice(0, 64);
  }
  return 'unknown_ip';
}

export interface RateLimitPolicy {
  name: string;
  limit: number;
  windowMs: number;
  uid?: string;
  store?: RateLimitStore;
}

/**
 * Applies rate limiting headers and sends HTTP `429` if the caller exceeds the policy.
 * Returns `true` when allowed, `false` when blocked (response already written).
 */
export function enforceRateLimit(
  req: VercelRequest,
  res: VercelResponse,
  policy: RateLimitPolicy
): boolean {
  const store = policy.store || defaultRateLimitStore;
  const ip = getClientIp(req);
  const key = policy.uid ? `${policy.name}:${ip}:${policy.uid}` : `${policy.name}:${ip}`;
  const result = store.consume(key, policy.limit, policy.windowMs);

  res.setHeader('X-RateLimit-Limit', String(result.limit));
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));
  res.setHeader('X-RateLimit-Reset', String(Math.ceil(result.resetAtMs / 1000)));

  if (!result.allowed) {
    recordMetric('rateLimited');
    res.setHeader('Retry-After', String(result.retryAfterSeconds));
    sendError(
      res,
      429,
      'RATE_LIMITED',
      `Too many requests. Please wait ${result.retryAfterSeconds}s and try again.`
    );
    return false;
  }

  return true;
}

/**
 * Lightweight honeypot bot check: rejects payloads where a hidden decoy field is populated.
 */
export function isHoneypotTriggered(body: Record<string, unknown> | null): boolean {
  if (!body) return false;
  const hp = body._hp ?? body.honeypot ?? body.botField;
  return typeof hp === 'string' && hp.trim().length > 0;
}
