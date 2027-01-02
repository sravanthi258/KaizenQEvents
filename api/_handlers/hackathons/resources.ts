// GET /api/hackathons/resources?eventId=<id>&category=<cat>&q=<search>
// Public/student read of published learning resources (no-store for immediate updates).

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  requireMethod,
  sendError,
} from '../../_lib/http.js';
import { enforceRateLimit } from '../../_lib/rateLimit.js';
import { isValidEventId } from '../../_lib/validation.js';

const ALLOWED_CATEGORIES = ['guide', 'pdf', 'video', 'documentation', 'template', 'dataset', 'other'];

function qp(req: VercelRequest, key: string): string {
  const raw = req.query?.[key];
  return (Array.isArray(raw) ? String(raw[0] || '') : typeof raw === 'string' ? raw : '').trim();
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (handleCors(req, res, ['GET'])) return;
  if (!requireMethod(req, res, ['GET'])) return;
  if (!enforceRateLimit(req, res, { name: 'resources_list', limit: 60, windowMs: 60_000 })) return;

  const eventId = qp(req, 'eventId');
  const category = qp(req, 'category').toLowerCase();
  const q = qp(req, 'q').toLowerCase();

  if (eventId && !isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'Invalid eventId query parameter.');
    return;
  }
  if (category && category !== 'all' && !ALLOWED_CATEGORIES.includes(category)) {
    sendError(res, 400, 'INVALID_CATEGORY', 'Unsupported resource category.');
    return;
  }

  try {
    const db = getAdminDb();
    let query = db.collection('resources').where('published', '==', true);
    if (eventId) {
      query = query.where('eventId', '==', eventId);
    }
    const snap = await query.limit(100).get();

    let resources = snap.docs.map((doc) => {
      const d = doc.data() as Record<string, unknown>;
      return {
        id: doc.id,
        eventId: String(d.eventId || ''),
        title: String(d.title || ''),
        description: String(d.description || ''),
        category: String(d.category || 'guide'),
        url: String(d.url || ''),
        tags: Array.isArray(d.tags) ? d.tags.filter((t): t is string => typeof t === 'string') : [],
        published: true,
        pinned: Boolean(d.pinned),
        createdAt: String(d.createdAt || ''),
        updatedAt: String(d.updatedAt || ''),
      };
    });

    if (category && category !== 'all') {
      resources = resources.filter((r) => r.category === category);
    }
    if (q) {
      resources = resources.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q) ||
          r.tags.some((t) => t.toLowerCase().includes(q))
      );
    }

    resources.sort((a, b) => {
      const pinDiff = Number(b.pinned) - Number(a.pinned);
      if (pinDiff !== 0) return pinDiff;
      return Date.parse(b.updatedAt || '') - Date.parse(a.updatedAt || '');
    });

    res.status(200).json({ ok: true, resources });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Resources service is not configured.');
      return;
    }
    sendError(res, 500, 'RESOURCES_FETCH_FAILED', 'Unable to load resources right now.');
  }
}
