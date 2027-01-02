// GET /api/judge/assignments[?eventId=<id>]
// Judge/admin-only view of assigned events, judging criteria rubric, finalized non-flagged submissions,
// and the judge's own saved scores. Conflict-of-interest submissions (judge is a team member) are flagged/excluded.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireJudgeOrAdmin } from '../../_lib/authMiddleware.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import { applySecurityHeaders, handleCors, requireMethod, sendError } from '../../_lib/http.js';
import { isValidEventId } from '../../_lib/validation.js';

const DEFAULT_CRITERIA = [
  { id: 'innovation', label: 'Innovation & Originality', maxScore: 10, weight: 25 },
  { id: 'technical', label: 'Technical Implementation', maxScore: 10, weight: 30 },
  { id: 'impact', label: 'Impact & Practicality', maxScore: 10, weight: 25 },
  { id: 'presentation', label: 'Demo & Presentation', maxScore: 10, weight: 20 },
];

function qp(req: VercelRequest, key: string): string {
  const raw = req.query?.[key];
  return (Array.isArray(raw) ? String(raw[0] || '') : typeof raw === 'string' ? raw : '').trim();
}

const getAssignmentsHandler = requireJudgeOrAdmin(async (req, res, user) => {
  const eventId = qp(req, 'eventId');
  if (eventId && !isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'Invalid eventId.');
    return;
  }

  try {
    const db = getAdminDb();

    // Fetch assignments for judge (admins see all active assignments or requested event)
    let assignQuery: FirebaseFirestore.Query = db.collection('eventJudges').where('active', '==', true);
    if (!user.isAdmin) {
      assignQuery = assignQuery.where('judgeUid', '==', user.uid);
    }
    if (eventId) {
      assignQuery = assignQuery.where('eventId', '==', eventId);
    }
    const assignSnap = await assignQuery.limit(50).get();

    const assignments: Record<string, unknown>[] = assignSnap.docs.map((doc) => ({
      id: doc.id,
      ...(doc.data() as Record<string, unknown>),
    }));

    const eventIds = Array.from(
      new Set(
        eventId
          ? user.isAdmin || assignments.some((a) => a.eventId === eventId)
            ? [eventId]
            : []
          : assignments.map((a) => String(a.eventId || '')).filter(Boolean)
      )
    );

    if (eventIds.length === 0) {
      res.status(200).json({ ok: true, assignments: [], events: [], submissions: [], scores: [] });
      return;
    }

    const eventDocs = await Promise.all(eventIds.map((id) => db.collection('events').doc(id).get()));
    const events = eventDocs
      .filter((d) => d.exists)
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        const hc = (data.hackathonConfig || {}) as Record<string, unknown>;
        const criteria = Array.isArray(hc.judgingCriteria) && hc.judgingCriteria.length > 0
          ? hc.judgingCriteria
          : DEFAULT_CRITERIA;
        return {
          id: d.id,
          title: String(data.title || d.id),
          resultsPublished: data.resultsPublished === true,
          criteria,
        };
      });

    const subSnaps = await Promise.all(
      eventIds.map((id) => db.collection('submissions').where('eventId', '==', id).limit(100).get())
    );
    const submissions = subSnaps.flatMap((snap) =>
      snap.docs
        .filter((d) => {
          const data = d.data() as Record<string, unknown>;
          return data.submissionStatus === 'final' && data.flagged !== true;
        })
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          const memberUids = Array.isArray(data.memberUids) ? (data.memberUids as string[]) : [];
          const hasConflict = memberUids.includes(user.uid);
          return {
            submissionId: d.id,
            eventId: String(data.eventId || ''),
            teamId: String(data.teamId || ''),
            teamName: String(data.teamName || ''),
            title: String(data.title || ''),
            tagline: String(data.tagline || ''),
            description: String(data.description || ''),
            track: String(data.track || ''),
            repoUrl: String(data.repoUrl || ''),
            demoUrl: String(data.demoUrl || ''),
            videoUrl: String(data.videoUrl || ''),
            deckUrl: String(data.deckUrl || ''),
            finalizedAt: typeof data.finalizedAt === 'string' ? data.finalizedAt : null,
            hasConflict,
          };
        })
    );

    const scoreSnaps = await Promise.all(
      eventIds.map((id) =>
        db
          .collection('judgeScores')
          .where('eventId', '==', id)
          .limit(200)
          .get()
      )
    );
    const scores: Record<string, unknown>[] = scoreSnaps
      .flatMap((s) => s.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) })))
      .filter((s) => user.isAdmin || (s as Record<string, unknown>).judgeUid === user.uid);

    res.status(200).json({ ok: true, assignments, events, submissions, scores });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Judge service is not configured.');
      return;
    }
    sendError(res, 500, 'JUDGE_ASSIGNMENTS_FAILED', 'Unable to load judge assignments.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (handleCors(req, res, ['GET'])) return;
  if (!requireMethod(req, res, ['GET'])) return;
  await getAssignmentsHandler(req, res);
}
