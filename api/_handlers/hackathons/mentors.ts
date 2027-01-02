// GET /api/hackathons/mentors?eventId=<id>&q=<search>
// Public/student list of active mentor profiles (no private emails or phone numbers exposed).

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

function qp(req: VercelRequest, key: string): string {
  const raw = req.query?.[key];
  return (Array.isArray(raw) ? String(raw[0] || '') : typeof raw === 'string' ? raw : '').trim();
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (handleCors(req, res, ['GET'])) return;
  if (!requireMethod(req, res, ['GET'])) return;
  if (!enforceRateLimit(req, res, { name: 'mentors_list', limit: 60, windowMs: 60_000 })) return;

  const eventId = qp(req, 'eventId');
  const q = qp(req, 'q').toLowerCase();

  if (eventId && !isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'Invalid eventId query parameter.');
    return;
  }

  try {
    const db = getAdminDb();
    const snap = await db.collection('mentors').where('active', '==', true).limit(100).get();

    let mentors = snap.docs.map((doc) => {
      const d = doc.data() as Record<string, unknown>;
      return {
        id: doc.id,
        name: String(d.name || ''),
        role: String(d.role || ''),
        company: String(d.company || ''),
        bio: String(d.bio || ''),
        expertise: Array.isArray(d.expertise)
          ? d.expertise.filter((e): e is string => typeof e === 'string')
          : [],
        availability: String(d.availability || ''),
        imageUrl: typeof d.imageUrl === 'string' ? d.imageUrl : '',
        linkedin: typeof d.linkedin === 'string' ? d.linkedin : '',
        eventIds: Array.isArray(d.eventIds)
          ? d.eventIds.filter((e): e is string => typeof e === 'string')
          : [],
        active: true,
      };
    });

    if (eventId) {
      mentors = mentors.filter((m) => m.eventIds.length === 0 || m.eventIds.includes(eventId));
    }
    if (q) {
      mentors = mentors.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.company.toLowerCase().includes(q) ||
          m.expertise.some((e) => e.toLowerCase().includes(q))
      );
    }

    res.status(200).json({ ok: true, mentors });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Mentors service is not configured.');
      return;
    }
    sendError(res, 500, 'MENTORS_FETCH_FAILED', 'Unable to load mentors right now.');
  }
}
