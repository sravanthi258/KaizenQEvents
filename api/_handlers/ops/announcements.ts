// GET /api/announcements[?eventId=<id>&eventIds=a,b] (rewritten to /api/ops/announcements)
// Public/student read-only feed returning STRICTLY published announcements.
// Never exposes draft announcements or internal admin author UIDs/emails.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { publicCache, sendNotModifiedIfMatch } from '../../_lib/cache.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import { applySecurityHeaders, handleCors, requireMethod, sendError } from '../../_lib/http.js';
import { enforceRateLimit } from '../../_lib/rateLimit.js';
import { attachRequestId, recordLatencyMs, recordMetric } from '../../_lib/telemetry.js';
import { isValidEventId } from '../../_lib/validation.js';

const CACHE_KEY = 'announcements:published:v1';
const CACHE_TTL_MS = 15_000;

interface PublicAnnouncement {
  id: string;
  title: string;
  body: string;
  scope: 'general' | 'event';
  eventId: string | null;
  priority: 'normal' | 'important';
  pinned: boolean;
  updatedAt: string;
}

function getQueryParam(req: VercelRequest, name: string): string {
  const raw = req.query?.[name];
  if (Array.isArray(raw)) return String(raw[0] || '').trim();
  return typeof raw === 'string' ? raw.trim() : '';
}

function sanitizePublic(id: string, data: Record<string, unknown>): PublicAnnouncement {
  return {
    id,
    title: typeof data.title === 'string' ? data.title : '',
    body: typeof data.body === 'string' ? data.body : '',
    scope: data.scope === 'event' ? 'event' : 'general',
    eventId: typeof data.eventId === 'string' && data.eventId ? data.eventId : null,
    priority: data.priority === 'important' ? 'important' : 'normal',
    pinned: data.pinned === true,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const startMs = Date.now();
  applySecurityHeaders(res);
  attachRequestId(req, res);
  recordMetric('requests');

  try {
    if (handleCors(req, res, ['GET'])) {
      return;
    }
    if (!requireMethod(req, res, ['GET'])) {
      return;
    }
    if (!enforceRateLimit(req, res, { name: 'announcements_list', limit: 60, windowMs: 60_000 })) {
      return;
    }

    const singleEventId = getQueryParam(req, 'eventId');
    const multiEventIdsRaw = getQueryParam(req, 'eventIds');
    const targetEventIds = new Set<string>();

    if (singleEventId) {
      if (!isValidEventId(singleEventId)) {
        sendError(res, 400, 'INVALID_EVENT_ID', 'Invalid eventId filter.');
        return;
      }
      targetEventIds.add(singleEventId);
    }
    if (multiEventIdsRaw) {
      for (const id of multiEventIdsRaw.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 20)) {
        if (isValidEventId(id)) {
          targetEventIds.add(id);
        }
      }
    }

    let allPublished: PublicAnnouncement[];
    const cached = publicCache.get<PublicAnnouncement[]>(CACHE_KEY);
    if (cached) {
      recordMetric('cacheHits');
      allPublished = cached.value;
    } else {
      recordMetric('cacheMisses');
      const db = getAdminDb();
      const snap = await db
        .collection('announcements')
        .where('published', '==', true)
        .limit(100)
        .get();

      allPublished = snap.docs
        .map((doc) => sanitizePublic(doc.id, doc.data() as Record<string, unknown>))
        .sort((a, b) => {
          const pinDiff = Number(b.pinned) - Number(a.pinned);
          if (pinDiff !== 0) return pinDiff;
          const timeA = a.updatedAt ? Date.parse(a.updatedAt) : 0;
          const timeB = b.updatedAt ? Date.parse(b.updatedAt) : 0;
          return timeB - timeA;
        });

      publicCache.set(CACHE_KEY, allPublished, CACHE_TTL_MS);
    }

    const announcements =
      targetEventIds.size === 0
        ? allPublished.filter((a) => a.scope === 'general')
        : allPublished.filter(
            (a) => a.scope === 'general' || (a.eventId && targetEventIds.has(a.eventId))
          );

    const payload = { ok: true as const, announcements };
    const etagKey = `${CACHE_KEY}:${Array.from(targetEventIds).sort().join(',')}`;
    const responseEtag = publicCache.set(etagKey, payload, CACHE_TTL_MS);

    res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60');
    if (sendNotModifiedIfMatch(req, res, responseEtag)) {
      return;
    }
    res.status(200).json(payload);
  } catch (err) {
    recordMetric('errors');
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Announcements service is not configured.');
      return;
    }
    sendError(res, 500, 'ANNOUNCEMENTS_FETCH_FAILED', 'Unable to load announcements right now.');
  } finally {
    recordLatencyMs(Date.now() - startMs);
  }
}
