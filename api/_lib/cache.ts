// Bounded in-process TTL + LRU cache with prefix invalidation and ETag helpers.
// Strictly for PUBLIC non-sensitive data only — never cache auth/admin/payment responses.

import { createHash } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';

interface CacheEntry<T> {
  value: T;
  etag: string;
  expiresAtMs: number;
}

const DEFAULT_MAX_ENTRIES = 500;

export class BoundedTtlCache {
  private readonly store = new Map<string, CacheEntry<unknown>>();
  private readonly maxEntries: number;
  public hits = 0;
  public misses = 0;
  public invalidations = 0;

  constructor(maxEntries = DEFAULT_MAX_ENTRIES) {
    this.maxEntries = maxEntries;
  }

  get<T>(key: string, nowMs = Date.now()): { value: T; etag: string } | null {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses++;
      return null;
    }
    if (entry.expiresAtMs <= nowMs) {
      this.store.delete(key);
      this.misses++;
      return null;
    }
    // Refresh LRU position
    this.store.delete(key);
    this.store.set(key, entry);
    this.hits++;
    return { value: entry.value as T, etag: entry.etag };
  }

  set<T>(key: string, value: T, ttlMs: number, nowMs = Date.now()): string {
    const etag = computeEtag(value);
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      // Evict least-recently-used key (first entry in Map insertion order)
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      value,
      etag,
      expiresAtMs: nowMs + Math.max(1000, ttlMs),
    });
    return etag;
  }

  invalidate(key: string): boolean {
    const deleted = this.store.delete(key);
    if (deleted) this.invalidations++;
    return deleted;
  }

  invalidatePrefix(prefix: string): number {
    let removed = 0;
    for (const key of Array.from(this.store.keys())) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        removed++;
      }
    }
    this.invalidations += removed;
    return removed;
  }

  clear(): void {
    this.invalidations += this.store.size;
    this.store.clear();
  }

  stats() {
    return {
      size: this.store.size,
      maxEntries: this.maxEntries,
      hits: this.hits,
      misses: this.misses,
      invalidations: this.invalidations,
    };
  }
}

export const publicCache = new BoundedTtlCache(500);

export function computeEtag(payload: unknown): string {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const digest = createHash('sha256').update(serialized).digest('hex').slice(0, 20);
  return `"${digest}"`;
}

/**
 * Returns true (and writes `304 Not Modified`) if the client's `If-None-Match` matches `etag`.
 */
export function sendNotModifiedIfMatch(
  req: VercelRequest,
  res: VercelResponse,
  etag: string
): boolean {
  res.setHeader('ETag', etag);
  const raw = req.headers['if-none-match'];
  const header = Array.isArray(raw) ? raw[0] : raw;
  if (typeof header !== 'string' || !header) return false;
  const tags = header.split(',').map((t: string) => t.trim());
  if (tags.includes(etag) || tags.includes('*')) {
    res.status(304).end();
    return true;
  }
  return false;
}
