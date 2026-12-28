// GET /api/events — public edge-cached published events catalog with ETag & invalidation.
// Invalidated immediately whenever `/api/admin/events` creates or updates an event.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { publicCache, sendNotModifiedIfMatch } from '../_lib/cache.js';
import { getAdminDb } from '../_lib/firebaseAdmin.js';
import { applySecurityHeaders, handleCors, requireMethod, sendError } from '../_lib/http.js';
import { enforceRateLimit } from '../_lib/rateLimit.js';
import { attachRequestId, recordLatencyMs, recordMetric } from '../_lib/telemetry.js';

const CACHE_KEY = 'events:published:v1';
const CACHE_TTL_MS = 15_000; // 15s in-process TTL (combined with 30s CDN edge cache)

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const startMs = Date.now();
  applySecurityHeaders(res);
  attachRequestId(req, res);
  recordMetric('requests');

  if (handleCors(req, res, ['GET'])) {
    return;
  }
  if (!requireMethod(req, res, ['GET'])) {
    return;
  }
  if (!enforceRateLimit(req, res, { name: 'events_list', limit: 60, windowMs: 60_000 })) {
    return;
  }

  try {
    const cached = publicCache.get<{ ok: true; events: Record<string, unknown>[] }>(CACHE_KEY);
    if (cached) {
      recordMetric('cacheHits');
      res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=120');
      res.setHeader('X-Cache', 'HIT');
      if (sendNotModifiedIfMatch(req, res, cached.etag)) {
        return;
      }
      res.status(200).json(cached.value);
      return;
    }

    recordMetric('cacheMisses');
    const db = getAdminDb();
    const snap = await db
      .collection('events')
      .where('published', '==', true)
      .limit(100)
      .get();

    const events = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    const payload: { ok: true; events: Record<string, unknown>[] } = { ok: true, events };
    const etag = publicCache.set(CACHE_KEY, payload, CACHE_TTL_MS);

    res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=120');
    res.setHeader('X-Cache', 'MISS');
    if (sendNotModifiedIfMatch(req, res, etag)) {
      return;
    }
    res.status(200).json(payload);
  } catch (err) {
    recordMetric('errors');
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Events catalog service is not configured.');
      return;
    }
    sendError(res, 500, 'EVENTS_FETCH_FAILED', 'Unable to load published events right now.');
  } finally {
    recordLatencyMs(Date.now() - startMs);
  }
}
