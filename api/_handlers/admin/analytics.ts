// GET /api/admin/analytics[?eventId=<id>&from=<iso>&to=<iso>]
// Live Firestore-backed platform analytics (Stage 5) — ZERO fabricated or hardcoded metrics.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireOrganizerOrAdmin } from '../../_lib/authMiddleware.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import { applySecurityHeaders, handleCors, requireMethod, sendError } from '../../_lib/http.js';
import { isValidEventId } from '../../_lib/validation.js';

function qp(req: VercelRequest, key: string): string {
  const raw = req.query?.[key];
  return (Array.isArray(raw) ? String(raw[0] || '') : typeof raw === 'string' ? raw : '').trim();
}

function toDayKey(raw: unknown): string | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null;
  }
  if (typeof raw === 'object' && raw !== null && 'toDate' in raw && typeof (raw as { toDate: unknown }).toDate === 'function') {
    const d = (raw as { toDate: () => Date }).toDate();
    return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : null;
  }
  return null;
}

const getAnalyticsHandler = requireOrganizerOrAdmin(async (req, res) => {
  const eventId = qp(req, 'eventId');
  const fromRaw = qp(req, 'from');
  const toRaw = qp(req, 'to');
  const fromMs = fromRaw ? Date.parse(fromRaw) : NaN;
  const toMs = toRaw ? Date.parse(toRaw) : NaN;

  if (eventId && !isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'Invalid eventId.');
    return;
  }

  try {
    const db = getAdminDb();
    const [
      usersSnap,
      eventsSnap,
      regsSnap,
      teamsSnap,
      subsSnap,
      judgesSnap,
      scoresSnap,
      resultsSnap,
      certsSnap,
      mentorsSnap,
      resourcesSnap,
    ] = await Promise.all([
      db.collection('users').limit(500).get(),
      db.collection('events').limit(100).get(),
      eventId ? db.collection('registrations').where('eventId', '==', eventId).limit(500).get() : db.collection('registrations').limit(500).get(),
      eventId ? db.collection('teams').where('eventId', '==', eventId).limit(300).get() : db.collection('teams').limit(300).get(),
      eventId ? db.collection('submissions').where('eventId', '==', eventId).limit(300).get() : db.collection('submissions').limit(300).get(),
      eventId ? db.collection('eventJudges').where('eventId', '==', eventId).limit(200).get() : db.collection('eventJudges').limit(200).get(),
      eventId ? db.collection('judgeScores').where('eventId', '==', eventId).limit(500).get() : db.collection('judgeScores').limit(500).get(),
      db.collection('results').limit(100).get(),
      eventId ? db.collection('certificates').where('eventId', '==', eventId).limit(500).get() : db.collection('certificates').limit(500).get(),
      db.collection('mentors').limit(100).get(),
      eventId ? db.collection('resources').where('eventId', '==', eventId).limit(200).get() : db.collection('resources').limit(200).get(),
    ]);

    const inDateRange = (raw: unknown): boolean => {
      if (!Number.isFinite(fromMs) && !Number.isFinite(toMs)) return true;
      const key = toDayKey(raw);
      if (!key) return false;
      const ms = Date.parse(key);
      if (Number.isFinite(fromMs) && ms < fromMs) return false;
      if (Number.isFinite(toMs) && ms > toMs) return false;
      return true;
    };

    const regs = regsSnap.docs
      .map((d) => d.data() as Record<string, unknown>)
      .filter((r) => r.status !== 'cancelled' && inDateRange(r.createdAt || r.registeredAt));
    const activeStudentUids = new Set(regs.map((r) => String(r.uid || '')).filter(Boolean));
    const subs = subsSnap.docs.map((d) => d.data() as Record<string, unknown>);
    const certs = certsSnap.docs
      .map((d) => d.data() as Record<string, unknown>)
      .filter((c) => c.revoked !== true);
    const publishedSet = new Set(
      resultsSnap.docs
        .filter((d) => (d.data() as Record<string, unknown>).resultsPublished === true)
        .map((d) => d.id)
    );

    const events: Record<string, unknown>[] = eventsSnap.docs
      .filter((d) => !eventId || d.id === eventId)
      .map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));

    const eventBreakdown = events.map((ev) => {
      const id = String(ev.id || '');
      const evRegs = regs.filter((r) => r.eventId === id).length;
      const evTeams = teamsSnap.docs.filter((d) => (d.data() as Record<string, unknown>).eventId === id).length;
      const evSubs = subs.filter((s) => s.eventId === id);
      const evScores = scoresSnap.docs.filter((d) => (d.data() as Record<string, unknown>).eventId === id).length;
      const evCerts = certs.filter((c) => c.eventId === id).length;
      return {
        eventId: id,
        title: String(ev.title || id),
        type: String(ev.type || 'event'),
        registrations: evRegs,
        teams: evTeams,
        submissions: evSubs.length,
        finalSubmissions: evSubs.filter((s) => s.submissionStatus === 'final').length,
        scores: evScores,
        certificates: evCerts,
        resultsPublished: publishedSet.has(id),
      };
    });

    const trendMap = new Map<string, number>();
    for (const r of regs) {
      const day = toDayKey(r.createdAt || r.registeredAt);
      if (day) trendMap.set(day, (trendMap.get(day) || 0) + 1);
    }
    const registrationTrend = Array.from(trendMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, count]) => ({ date, count }));

    res.status(200).json({
      ok: true,
      analytics: {
        totals: {
          users: usersSnap.docs.length,
          activeStudents: activeStudentUids.size,
          events: events.length,
          registrations: regs.length,
          teams: teamsSnap.docs.length,
          submissions: subs.length,
          draftSubmissions: subs.filter((s) => s.submissionStatus === 'draft').length,
          finalSubmissions: subs.filter((s) => s.submissionStatus === 'final').length,
          judges: new Set(judgesSnap.docs.filter((d) => (d.data() as Record<string, unknown>).active === true).map((d) => String((d.data() as Record<string, unknown>).judgeUid || ''))).size,
          scores: scoresSnap.docs.length,
          publishedResultsEvents: eventId ? Number(publishedSet.has(eventId)) : publishedSet.size,
          certificates: certs.length,
          mentors: mentorsSnap.docs.filter((d) => (d.data() as Record<string, unknown>).active === true).length,
          resources: resourcesSnap.docs.length,
        },
        eventBreakdown,
        registrationTrend,
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Analytics service is not configured.');
      return;
    }
    sendError(res, 500, 'ANALYTICS_FAILED', 'Unable to load analytics right now.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (handleCors(req, res, ['GET'])) return;
  if (!requireMethod(req, res, ['GET'])) return;
  await getAnalyticsHandler(req, res);
}
