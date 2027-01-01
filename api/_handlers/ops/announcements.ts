// GET /api/announcements[?eventId=<id>&eventIds=a,b] (rewritten to /api/ops/announcements)
// Public/student read-only feed returning STRICTLY published announcements.
// Reads live from Firestore with `Cache-Control: no-store` so newly published, edited,
// or unpublished announcements appear immediately across all Vercel serverless instances
// and CDN edges (no stale cross-instance cache invalidation lag).
// Never exposes draft announcements or internal admin author UIDs/emails.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import { applySecurityHeaders, handleCors, requireMethod, sendError } from '../../_lib/http.js';
import { enforceRateLimit } from '../../_lib/rateLimit.js';
import { attachRequestId, recordLatencyMs, recordMetric } from '../../_lib/telemetry.js';
import { isValidEventId } from '../../_lib/validation.js';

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

    const db = getAdminDb();
    const snap = await db
      .collection('announcements')
      .where('published', '==', true)
      .limit(100)
      .get();

    const allPublished = snap.docs
      .map((doc) => sanitizePublic(doc.id, doc.data() as Record<string, unknown>))
      .sort((a, b) => {
        const pinDiff = Number(b.pinned) - Number(a.pinned);
        if (pinDiff !== 0) return pinDiff;
        const timeA = a.updatedAt ? Date.parse(a.updatedAt) : 0;
        const timeB = b.updatedAt ? Date.parse(b.updatedAt) : 0;
        return timeB - timeA;
      });

    const announcements =
      targetEventIds.size === 0
        ? allPublished.filter((a) => a.scope === 'general')
        : allPublished.filter(
            (a) => a.scope === 'general' || (a.eventId && targetEventIds.has(a.eventId))
          );

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Cache', 'BYPASS');
    res.status(200).json({ ok: true as const, announcements });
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
