// GET / POST /api/judge/scores
// Judge-only scoring with criterion bounds, assignment check, conflict-of-interest check,
// draft/final score lock, weighted 0–100 normalization, and written feedback.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { FieldValue } from 'firebase-admin/firestore';
import { writeAuditLogInTx } from '../../_lib/audit.js';
import { requireJudgeOrAdmin } from '../../_lib/authMiddleware.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  readJsonBody,
  requireMethod,
  sendError,
} from '../../_lib/http.js';
import { cleanMultilineText, cleanText, isValidEventId } from '../../_lib/validation.js';
import { enforceRateLimit } from '../../_lib/rateLimit.js';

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

const postScoreHandler = requireJudgeOrAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }

  const eventId = typeof body.eventId === 'string' ? body.eventId.trim() : '';
  const submissionId = typeof body.submissionId === 'string' ? body.submissionId.trim() : '';
  const status = String(body.status || 'draft').trim().toLowerCase();
  const feedback = cleanMultilineText(body.feedback, 2000);
  const rawCriteriaScores = body.criteriaScores;

  if (!isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'A valid eventId is required.');
    return;
  }
  if (!submissionId || submissionId.includes('/')) {
    sendError(res, 400, 'INVALID_SUBMISSION_ID', 'A valid submissionId is required.');
    return;
  }
  if (status !== 'draft' && status !== 'final') {
    sendError(res, 400, 'INVALID_SCORE_STATUS', 'Score status must be "draft" or "final".');
    return;
  }
  if (!rawCriteriaScores || typeof rawCriteriaScores !== 'object' || Array.isArray(rawCriteriaScores)) {
    sendError(res, 400, 'INVALID_CRITERIA_SCORES', 'criteriaScores object is required.');
    return;
  }

  try {
    const db = getAdminDb();
    const scoreId = `${eventId}_${submissionId}_${user.uid}`;
    const assignRef = db.collection('eventJudges').doc(`${eventId}_${user.uid}`);
    const eventRef = db.collection('events').doc(eventId);
    const subRef = db.collection('submissions').doc(submissionId);
    const scoreRef = db.collection('judgeScores').doc(scoreId);

    type Outcome =
      | { kind: 'ok'; score: Record<string, unknown> }
      | { kind: 'error'; status: number; code: string; message: string };

    const outcome = await db.runTransaction<Outcome>(async (tx) => {
      const [assignSnap, eventSnap, subSnap, existingScoreSnap] = await Promise.all([
        tx.get(assignRef),
        tx.get(eventRef),
        tx.get(subRef),
        tx.get(scoreRef),
      ]);

      if (!user.isAdmin && (!assignSnap.exists || (assignSnap.data() as Record<string, unknown>).active !== true)) {
        return {
          kind: 'error',
          status: 403,
          code: 'JUDGE_NOT_ASSIGNED',
          message: 'You are not assigned to judge this event.',
        };
      }
      if (!eventSnap.exists) {
        return { kind: 'error', status: 404, code: 'EVENT_NOT_FOUND', message: 'Event not found.' };
      }
      if (!subSnap.exists) {
        return { kind: 'error', status: 404, code: 'SUBMISSION_NOT_FOUND', message: 'Submission not found.' };
      }

      const sub = subSnap.data() as Record<string, unknown>;
      if (String(sub.eventId || '') !== eventId) {
        return { kind: 'error', status: 400, code: 'EVENT_MISMATCH', message: 'Submission does not belong to this event.' };
      }
      if (sub.submissionStatus !== 'final') {
        return { kind: 'error', status: 409, code: 'SUBMISSION_NOT_FINAL', message: 'Only finalized submissions can be scored.' };
      }
      if (sub.flagged === true) {
        return { kind: 'error', status: 409, code: 'SUBMISSION_FLAGGED', message: 'Flagged submissions cannot be scored.' };
      }

      const memberUids = Array.isArray(sub.memberUids) ? (sub.memberUids as string[]) : [];
      if (memberUids.includes(user.uid)) {
        return {
          kind: 'error',
          status: 403,
          code: 'CONFLICT_OF_INTEREST',
          message: 'Judges cannot score their own team\'s submission.',
        };
      }

      if (existingScoreSnap.exists) {
        const prev = existingScoreSnap.data() as Record<string, unknown>;
        if (prev.status === 'final') {
          return {
            kind: 'error',
            status: 409,
            code: 'SCORE_FINALIZED',
            message: 'Final scores cannot be modified once submitted.',
          };
        }
      }

      const eventData = eventSnap.data() as Record<string, unknown>;
      const hc = (eventData.hackathonConfig || {}) as Record<string, unknown>;
      const criteria: Criterion[] =
        Array.isArray(hc.judgingCriteria) && hc.judgingCriteria.length > 0
          ? (hc.judgingCriteria as Criterion[])
          : DEFAULT_CRITERIA;

      const inputScores = rawCriteriaScores as Record<string, unknown>;
      const cleanedScores: Record<string, number> = {};
      let rawTotal = 0;
      let maxPossibleRaw = 0;
      let totalWeight = 0;
      let weightedSum = 0;

      for (const c of criteria) {
        const max = Number(c.maxScore) > 0 ? Number(c.maxScore) : 10;
        const w = Number(c.weight) > 0 ? Number(c.weight) : 1;
        maxPossibleRaw += max;
        totalWeight += w;

        const val = inputScores[c.id];
        if (val === undefined || val === null || val === '') {
          if (status === 'final') {
            return {
              kind: 'error',
              status: 400,
              code: 'MISSING_CRITERION_SCORE',
              message: `Score for "${c.label}" is required before submitting final score.`,
            };
          }
          continue;
        }
        const num = Number(val);
        if (!Number.isFinite(num) || num < 0 || num > max) {
          return {
            kind: 'error',
            status: 400,
            code: 'INVALID_SCORE_RANGE',
            message: `Score for "${c.label}" must be between 0 and ${max}.`,
          };
        }
        const rounded = Math.round(num * 100) / 100;
        cleanedScores[c.id] = rounded;
        rawTotal += rounded;
        weightedSum += (rounded / max) * w;
      }

      const weightedTotal = totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 10000) / 100 : 0;
      const nowIso = new Date().toISOString();
      const judgeName =
        cleanText(user.claims.name, 100) || (user.email ? user.email.split('@')[0] : 'Judge');

      const doc: Record<string, unknown> = {
        id: scoreId,
        eventId,
        submissionId,
        teamId: String(sub.teamId || ''),
        judgeUid: user.uid,
        judgeName,
        criteriaScores: cleanedScores,
        weightedTotal,
        rawTotal: Math.round(rawTotal * 100) / 100,
        maxPossibleRaw: Math.round(maxPossibleRaw * 100) / 100,
        feedback,
        status,
        submittedAt: status === 'final' ? nowIso : null,
        updatedAt: nowIso,
      };

      tx.set(
        scoreRef,
        {
          ...doc,
          updatedAtServer: FieldValue.serverTimestamp(),
          ...(status === 'final' ? { submittedAtServer: FieldValue.serverTimestamp() } : {}),
        },
        { merge: true }
      );

      if (status === 'final') {
        writeAuditLogInTx(db, tx, {
          action: 'score.finalize',
          actor: user,
          targetType: 'score',
          targetId: scoreId,
          summary: `Final score submitted (${weightedTotal}/100) for "${submissionId}"`,
          metadata: { eventId, submissionId, weightedTotal },
        });
      }

      return { kind: 'ok', score: doc };
    });

    if (outcome.kind === 'error') {
      sendError(res, outcome.status, outcome.code, outcome.message);
      return;
    }

    res.status(200).json({ ok: true, score: outcome.score });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Scoring service is not configured.');
      return;
    }
    sendError(res, 500, 'SCORE_SAVE_FAILED', 'Unable to save score right now.');
  }
});

const getScoresHandler = requireJudgeOrAdmin(async (req, res, user) => {
  const rawEventId = Array.isArray(req.query?.eventId) ? req.query.eventId[0] : req.query?.eventId;
  const eventId = typeof rawEventId === 'string' ? rawEventId.trim() : '';
  if (!isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'A valid eventId is required.');
    return;
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('judgeScores').where('eventId', '==', eventId).limit(300).get();
    const allScores: Record<string, unknown>[] = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Record<string, unknown>),
    }));
    const scores = allScores.filter((s) => user.isAdmin || s.judgeUid === user.uid);
    res.status(200).json({ ok: true, scores });
  } catch {
    sendError(res, 500, 'SCORES_FETCH_FAILED', 'Unable to load scores.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (handleCors(req, res, ['GET', 'POST'])) return;
  if (!requireMethod(req, res, ['GET', 'POST'])) return;
  if (!enforceRateLimit(req, res, { name: 'judge_scores', limit: 60, windowMs: 60_000 })) return;
  if (req.method === 'GET') await getScoresHandler(req, res);
  else await postScoreHandler(req, res);
}
