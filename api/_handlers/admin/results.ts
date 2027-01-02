// GET /api/admin/results?eventId=<id> — compute live preview leaderboard from final judge scores
// POST /api/admin/results — compute & save approved/draft results snapshot with placements
// PATCH /api/admin/results — publish/unpublish results + trigger participant notifications

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { FieldValue } from 'firebase-admin/firestore';
import { writeAuditLogInTx } from '../../_lib/audit.js';
import { requireAdmin, requireOrganizerOrAdmin } from '../../_lib/authMiddleware.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  readJsonBody,
  requireMethod,
  sendError,
} from '../../_lib/http.js';
import { sendBulkNotifications } from '../../_lib/notifications.js';
import { isValidEventId } from '../../_lib/validation.js';

interface Criterion {
  id: string;
  label: string;
  maxScore: number;
  weight: number;
}

const DEFAULT_CRITERIA: Criterion[] = [
  { id: 'innovation', label: 'Innovation & Originality', maxScore: 10, weight: 25 },
  { id: 'technical', label: 'Technical Implementation', maxScore: 10, weight: 30 },
  { id: 'impact', label: 'Impact & Practicality', maxScore: 10, weight: 25 },
  { id: 'presentation', label: 'Demo & Presentation', maxScore: 10, weight: 20 },
];

async function computeLeaderboard(db: ReturnType<typeof getAdminDb>, eventId: string) {
  const [eventSnap, subsSnap, scoresSnap, existingResultsSnap] = await Promise.all([
    db.collection('events').doc(eventId).get(),
    db.collection('submissions').where('eventId', '==', eventId).limit(200).get(),
    db.collection('judgeScores').where('eventId', '==', eventId).limit(500).get(),
    db.collection('results').doc(eventId).get(),
  ]);

  if (!eventSnap.exists) return null;

  const eventData = eventSnap.data() as Record<string, unknown>;
  const hc = (eventData.hackathonConfig || {}) as Record<string, unknown>;
  const criteria: Criterion[] =
    Array.isArray(hc.judgingCriteria) && hc.judgingCriteria.length > 0
      ? (hc.judgingCriteria as Criterion[])
      : DEFAULT_CRITERIA;

  const finalScoresBySub = new Map<string, Record<string, unknown>[]>();
  for (const doc of scoresSnap.docs) {
    const s = doc.data() as Record<string, unknown>;
    if (s.status !== 'final') continue;
    const sid = String(s.submissionId || '');
    const list = finalScoresBySub.get(sid) || [];
    list.push(s);
    finalScoresBySub.set(sid, list);
  }

  const existingPlacements = new Map<string, string | null>();
  if (existingResultsSnap.exists) {
    const prev = existingResultsSnap.data() as Record<string, unknown>;
    const prevEntries = Array.isArray(prev.entries) ? (prev.entries as Record<string, unknown>[]) : [];
    for (const e of prevEntries) {
      existingPlacements.set(String(e.submissionId || ''), (e.placement as string | null) ?? null);
    }
  }

  const entries = subsSnap.docs
    .filter((doc) => {
      const d = doc.data() as Record<string, unknown>;
      return d.submissionStatus === 'final' && d.flagged !== true;
    })
    .map((doc) => {
      const d = doc.data() as Record<string, unknown>;
      const subScores = finalScoresBySub.get(doc.id) || [];
      const judgeCount = subScores.length;
      const averageScore =
        judgeCount > 0
          ? Math.round(
              (subScores.reduce((acc, s) => acc + (Number(s.weightedTotal) || 0), 0) / judgeCount) * 100
            ) / 100
          : 0;

      const criterionAverages: Record<string, number> = {};
      for (const c of criteria) {
        if (judgeCount === 0) {
          criterionAverages[c.id] = 0;
        } else {
          const vals = subScores
            .map((s) => {
              const cs = (s.criteriaScores || {}) as Record<string, unknown>;
              return Number(cs[c.id]);
            })
            .filter((n) => Number.isFinite(n));
          criterionAverages[c.id] =
            vals.length > 0 ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : 0;
        }
      }

      return {
        rank: 0,
        submissionId: doc.id,
        eventId,
        teamId: String(d.teamId || ''),
        teamName: String(d.teamName || ''),
        title: String(d.title || ''),
        tagline: String(d.tagline || ''),
        track: String(d.track || ''),
        judgeCount,
        averageScore,
        criterionAverages,
        placement: existingPlacements.get(doc.id) ?? null,
        tieBrokenBy: null as string | null,
        isPublic: d.isPublic === true && d.showcaseApproved === true,
        _finalizedAt: typeof d.finalizedAt === 'string' ? Date.parse(d.finalizedAt) : Infinity,
      };
    });

  // Deterministic tie-breaking: 1) averageScore desc, 2) highest-weight criterion desc, 3) judgeCount desc, 4) earlier finalizedAt asc
  const primaryCriterion = [...criteria].sort((a, b) => (Number(b.weight) || 0) - (Number(a.weight) || 0))[0];
  entries.sort((a, b) => {
    if (b.averageScore !== a.averageScore) return b.averageScore - a.averageScore;
    if (primaryCriterion) {
      const av = a.criterionAverages[primaryCriterion.id] || 0;
      const bv = b.criterionAverages[primaryCriterion.id] || 0;
      if (bv !== av) {
        a.tieBrokenBy = primaryCriterion.label;
        b.tieBrokenBy = primaryCriterion.label;
        return bv - av;
      }
    }
    if (b.judgeCount !== a.judgeCount) return b.judgeCount - a.judgeCount;
    return a._finalizedAt - b._finalizedAt;
  });

  // Assign ranks (dense tie rank on exact equal averageScore + primary criterion)
  const cleanEntries = entries.map((e, idx) => {
    const prev = idx > 0 ? entries[idx - 1] : null;
    const isExactTie =
      prev &&
      prev.averageScore === e.averageScore &&
      (!primaryCriterion ||
        (prev.criterionAverages[primaryCriterion.id] || 0) === (e.criterionAverages[primaryCriterion.id] || 0));
    const rank = isExactTie && prev ? prev.rank : idx + 1;
    e.rank = rank;
    const { _finalizedAt, ...clean } = e;
    void _finalizedAt;
    return clean;
  });

  const existing = existingResultsSnap.exists ? (existingResultsSnap.data() as Record<string, unknown>) : null;
  return {
    eventId,
    eventTitle: String(eventData.title || eventId),
    criteria,
    entries: cleanEntries,
    resultsPublished: existing?.resultsPublished === true,
    approved: existing?.approved === true,
    publishedAt: typeof existing?.publishedAt === 'string' ? existing.publishedAt : null,
  };
}

const getHandler = requireOrganizerOrAdmin(async (req, res) => {
  const rawEventId = Array.isArray(req.query?.eventId) ? req.query.eventId[0] : req.query?.eventId;
  const eventId = typeof rawEventId === 'string' ? rawEventId.trim() : '';
  if (!isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'A valid eventId is required.');
    return;
  }
  try {
    const db = getAdminDb();
    const computed = await computeLeaderboard(db, eventId);
    if (!computed) {
      sendError(res, 404, 'EVENT_NOT_FOUND', 'Event not found.');
      return;
    }
    res.status(200).json({ ok: true, results: computed });
  } catch {
    sendError(res, 500, 'RESULTS_COMPUTE_FAILED', 'Unable to compute results.');
  }
});

const postSaveResultsHandler = requireAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  const eventId = typeof body?.eventId === 'string' ? body.eventId.trim() : '';
  if (!isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'A valid eventId is required.');
    return;
  }
  try {
    const db = getAdminDb();
    const computed = await computeLeaderboard(db, eventId);
    if (!computed) {
      sendError(res, 404, 'EVENT_NOT_FOUND', 'Event not found.');
      return;
    }

    const placementOverrides =
      body?.placements && typeof body.placements === 'object'
        ? (body.placements as Record<string, unknown>)
        : {};
    const validPlacements = new Set(['winner', 'runner_up', 'second_runner_up', 'honorable_mention', '']);
    const entries = computed.entries.map((e) => {
      if (e.submissionId in placementOverrides) {
        const raw = String(placementOverrides[e.submissionId] || '').trim().toLowerCase();
        return { ...e, placement: validPlacements.has(raw) && raw ? raw : null };
      }
      return e;
    });

    const nowIso = new Date().toISOString();
    const approved = typeof body?.approved === 'boolean' ? body.approved : true;
    const record = {
      eventId,
      criteria: computed.criteria,
      entries,
      approved,
      resultsPublished: computed.resultsPublished,
      publishedAt: computed.publishedAt,
      updatedAt: nowIso,
      updatedBy: user.uid,
      updatedAtServer: FieldValue.serverTimestamp(),
    };

    await db.runTransaction(async (tx) => {
      tx.set(db.collection('results').doc(eventId), record, { merge: true });
      writeAuditLogInTx(db, tx, {
        action: 'result.save',
        actor: user,
        targetType: 'result',
        targetId: eventId,
        summary: `Saved computed results (${entries.length} entries, approved=${approved}) for "${eventId}"`,
        metadata: { eventId, entryCount: entries.length, approved },
      });
    });

    res.status(200).json({ ok: true, results: record });
  } catch {
    sendError(res, 500, 'RESULTS_SAVE_FAILED', 'Unable to save results.');
  }
});

const patchPublishHandler = requireAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  const eventId = typeof body?.eventId === 'string' ? body.eventId.trim() : '';
  if (!isValidEventId(eventId) || typeof body?.resultsPublished !== 'boolean') {
    sendError(res, 400, 'INVALID_REQUEST', 'Provide eventId and boolean resultsPublished.');
    return;
  }
  try {
    const db = getAdminDb();
    const ref = db.collection('results').doc(eventId);
    const snap = await ref.get();
    if (!snap.exists) {
      sendError(res, 404, 'RESULTS_NOT_FOUND', 'Compute and save results before publishing.');
      return;
    }
    const existing = snap.data() as Record<string, unknown>;
    if (body.resultsPublished && existing.approved !== true) {
      sendError(res, 409, 'RESULTS_NOT_APPROVED', 'Approve results before publishing.');
      return;
    }

    const nowIso = new Date().toISOString();
    const publish = body.resultsPublished === true;
    await db.runTransaction(async (tx) => {
      tx.update(ref, {
        resultsPublished: publish,
        publishedAt: publish ? nowIso : null,
        updatedAt: nowIso,
        updatedAtServer: FieldValue.serverTimestamp(),
      });
      tx.update(db.collection('events').doc(eventId), {
        resultsPublished: publish,
        updatedAt: nowIso,
      });
      writeAuditLogInTx(db, tx, {
        action: publish ? 'result.publish' : 'result.unpublish',
        actor: user,
        targetType: 'result',
        targetId: eventId,
        summary: `${publish ? 'Published' : 'Unpublished'} results for "${eventId}"`,
        metadata: { eventId, resultsPublished: publish },
      });
    });

    if (publish) {
      const regSnap = await db.collection('registrations').where('eventId', '==', eventId).limit(100).get();
      const uids = Array.from(
        new Set(
          regSnap.docs
            .map((d) => String((d.data() as Record<string, unknown>).uid || ''))
            .filter(Boolean)
        )
      );
      await sendBulkNotifications(
        db,
        uids.map((uid) => ({
          uid,
          title: `Results Published — ${eventId}`,
          message: `The official leaderboard and winners for ${eventId} are now live!`,
          category: 'results',
          link: `/events/${eventId}/leaderboard`,
        }))
      );
    }

    res.status(200).json({
      ok: true,
      eventId,
      resultsPublished: publish,
      publishedAt: publish ? nowIso : null,
    });
  } catch {
    sendError(res, 500, 'RESULTS_PUBLISH_FAILED', 'Unable to update results publication.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (handleCors(req, res, ['GET', 'POST', 'PATCH'])) return;
  if (!requireMethod(req, res, ['GET', 'POST', 'PATCH'])) return;
  if (req.method === 'GET') await getHandler(req, res);
  else if (req.method === 'POST') await postSaveResultsHandler(req, res);
  else await patchPublishHandler(req, res);
}
