// GET /api/hackathons/leaderboard?eventId=<id>[&track=<track>]
// Public ONLY when `results/{eventId}.resultsPublished === true` (no-store for instant publish/unpublish).
// Never exposes UIDs, emails, phone numbers, or internal judge notes.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import { applySecurityHeaders, handleCors, requireMethod, sendError } from '../../_lib/http.js';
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
  if (!enforceRateLimit(req, res, { name: 'leaderboard_read', limit: 60, windowMs: 60_000 })) return;

  const eventId = qp(req, 'eventId');
  const track = qp(req, 'track').toLowerCase();

  if (!isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'A valid eventId is required.');
    return;
  }

  try {
    const db = getAdminDb();
    const [resultsSnap, eventSnap] = await Promise.all([
      db.collection('results').doc(eventId).get(),
      db.collection('events').doc(eventId).get(),
    ]);

    if (!eventSnap.exists) {
      sendError(res, 404, 'EVENT_NOT_FOUND', 'Event not found.');
      return;
    }

    const eventTitle = String((eventSnap.data() as Record<string, unknown>).title || eventId);
    if (!resultsSnap.exists) {
      res.status(200).json({ ok: true, published: false, eventId, eventTitle, entries: [], criteria: [] });
      return;
    }

    const data = resultsSnap.data() as Record<string, unknown>;
    if (data.resultsPublished !== true) {
      res.status(200).json({ ok: true, published: false, eventId, eventTitle, entries: [], criteria: [] });
      return;
    }

    let entries = Array.isArray(data.entries) ? (data.entries as Record<string, unknown>[]) : [];
    if (track && track !== 'all') {
      entries = entries.filter((e) => String(e.track || '').toLowerCase() === track);
    }

    // Strict public allowlist (zero UIDs/emails/phones; redact private project tagline)
    const safeEntries = entries.map((e) => {
      const publicOptIn = e.isPublic === true;
      return {
        rank: Number(e.rank) || 0,
        submissionId: String(e.submissionId || ''),
        eventId,
        teamId: String(e.teamId || ''),
        teamName: String(e.teamName || ''),
        title: publicOptIn ? String(e.title || '') : 'Private Project',
        tagline: publicOptIn ? String(e.tagline || '') : '',
        track: String(e.track || ''),
        judgeCount: Number(e.judgeCount) || 0,
        averageScore: Number(e.averageScore) || 0,
        criterionAverages:
          e.criterionAverages && typeof e.criterionAverages === 'object' ? e.criterionAverages : {},
        placement: e.placement || null,
        tieBrokenBy: e.tieBrokenBy || null,
        isPublic: publicOptIn,
      };
    });

    res.status(200).json({
      ok: true,
      published: true,
      eventId,
      eventTitle,
      publishedAt: typeof data.publishedAt === 'string' ? data.publishedAt : null,
      criteria: Array.isArray(data.criteria) ? data.criteria : [],
      entries: safeEntries,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Leaderboard service is not configured.');
      return;
    }
    sendError(res, 500, 'LEADERBOARD_FETCH_FAILED', 'Unable to load leaderboard right now.');
  }
}
