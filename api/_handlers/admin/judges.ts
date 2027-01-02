// GET / POST / PATCH / DELETE /api/admin/judges
// Admin management of judge assignments, evaluation rubric criteria, and score monitoring.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { FieldValue } from 'firebase-admin/firestore';
import { writeAuditLogInTx } from '../../_lib/audit.js';
import { requireAdmin, requireOrganizerOrAdmin } from '../../_lib/authMiddleware.js';
import { getAdminAuth, getAdminDb } from '../../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  readJsonBody,
  requireMethod,
  sendError,
} from '../../_lib/http.js';
import { sendInAppNotification } from '../../_lib/notifications.js';
import { cleanText, isValidEventId } from '../../_lib/validation.js';

const getJudgesHandler = requireOrganizerOrAdmin(async (req, res) => {
  const rawEventId = Array.isArray(req.query?.eventId) ? req.query.eventId[0] : req.query?.eventId;
  const eventId = typeof rawEventId === 'string' ? rawEventId.trim() : '';
  if (eventId && !isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'Invalid eventId.');
    return;
  }
  try {
    const db = getAdminDb();
    let assignQuery: FirebaseFirestore.Query = db.collection('eventJudges');
    let scoreQuery: FirebaseFirestore.Query = db.collection('judgeScores');
    if (eventId) {
      assignQuery = assignQuery.where('eventId', '==', eventId);
      scoreQuery = scoreQuery.where('eventId', '==', eventId);
    }
    const [assignSnap, scoreSnap] = await Promise.all([
      assignQuery.limit(100).get(),
      scoreQuery.limit(300).get(),
    ]);
    const assignments = assignSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));
    const scores = scoreSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));
    res.status(200).json({ ok: true, assignments, scores });
  } catch {
    sendError(res, 500, 'JUDGES_FETCH_FAILED', 'Unable to load judge assignments.');
  }
});

const assignJudgeHandler = requireAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }
  const eventId = typeof body.eventId === 'string' ? body.eventId.trim() : '';
  const judgeEmail = typeof body.judgeEmail === 'string' ? body.judgeEmail.trim().toLowerCase() : '';
  const judgeUidInput = typeof body.judgeUid === 'string' ? body.judgeUid.trim() : '';
  const judgeName = cleanText(body.judgeName, 100);

  if (!isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'A valid eventId is required.');
    return;
  }
  if (!judgeEmail && !judgeUidInput) {
    sendError(res, 400, 'MISSING_JUDGE', 'Provide judgeEmail or judgeUid.');
    return;
  }

  try {
    const db = getAdminDb();
    let targetUid = judgeUidInput;
    let resolvedEmail = judgeEmail;
    let resolvedName = judgeName;

    // Resolve Auth user when possible (sets judge claim safely if requested)
    try {
      const auth = getAdminAuth();
      const targetUser = judgeUidInput
        ? await auth.getUser(judgeUidInput)
        : await auth.getUserByEmail(judgeEmail);
      targetUid = targetUser.uid;
      resolvedEmail = targetUser.email || judgeEmail;
      resolvedName = resolvedName || targetUser.displayName || resolvedEmail.split('@')[0];

      const claims = targetUser.customClaims || {};
      if (claims.admin !== true && claims.role !== 'admin' && claims.role !== 'judge') {
        await auth.setCustomUserClaims(targetUid, { ...claims, role: 'judge' });
      }
    } catch {
      if (!targetUid) {
        sendError(res, 404, 'JUDGE_USER_NOT_FOUND', 'No Firebase Auth account found for that judge email.');
        return;
      }
    }

    const eventSnap = await db.collection('events').doc(eventId).get();
    if (!eventSnap.exists) {
      sendError(res, 404, 'EVENT_NOT_FOUND', 'Event not found.');
      return;
    }
    const eventTitle = String((eventSnap.data() as Record<string, unknown>).title || eventId);
    const assignId = `${eventId}_${targetUid}`;
    const assignRef = db.collection('eventJudges').doc(assignId);
    const nowIso = new Date().toISOString();

    const record = {
      id: assignId,
      eventId,
      eventTitle,
      judgeUid: targetUid,
      judgeEmail: resolvedEmail,
      judgeName: resolvedName || 'Judge',
      active: true,
      assignedBy: user.uid,
      assignedAt: nowIso,
      updatedAt: nowIso,
      updatedAtServer: FieldValue.serverTimestamp(),
    };

    await db.runTransaction(async (tx) => {
      tx.set(assignRef, record, { merge: true });
      writeAuditLogInTx(db, tx, {
        action: 'judge.assign',
        actor: user,
        targetType: 'judge',
        targetId: assignId,
        summary: `Assigned judge ${resolvedEmail || targetUid} to "${eventId}"`,
        metadata: { eventId, judgeUid: targetUid },
      });
    });

    await sendInAppNotification(db, {
      uid: targetUid,
      title: `Assigned as Judge — ${eventTitle}`,
      message: `You have been assigned to evaluate project submissions for ${eventTitle}.`,
      category: 'judge',
      link: '/judge',
    });

    res.status(201).json({ ok: true, assignment: record });
  } catch {
    sendError(res, 500, 'JUDGE_ASSIGN_FAILED', 'Unable to assign judge right now.');
  }
});

const patchRubricOrAssignmentHandler = requireAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }

  // Branch A: update judging criteria rubric on an event
  if (Array.isArray(body.criteria)) {
    const eventId = typeof body.eventId === 'string' ? body.eventId.trim() : '';
    if (!isValidEventId(eventId)) {
      sendError(res, 400, 'INVALID_EVENT_ID', 'A valid eventId is required.');
      return;
    }
    const criteria = body.criteria
      .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
      .slice(0, 10)
      .map((c, idx) => ({
        id: cleanText(c.id || `c_${idx + 1}`, 40).toLowerCase().replace(/[^a-z0-9_]/g, '_'),
        label: cleanText(c.label, 80),
        description: cleanText(c.description, 200),
        maxScore: Math.max(1, Math.min(100, Number(c.maxScore) || 10)),
        weight: Math.max(1, Math.min(100, Number(c.weight) || 10)),
      }))
      .filter((c) => c.id && c.label);

    if (criteria.length === 0) {
      sendError(res, 400, 'INVALID_CRITERIA', 'Provide at least one valid judging criterion.');
      return;
    }
    try {
      const db = getAdminDb();
      const eventRef = db.collection('events').doc(eventId);
      const snap = await eventRef.get();
      if (!snap.exists) {
        sendError(res, 404, 'EVENT_NOT_FOUND', 'Event not found.');
        return;
      }
      const existing = snap.data() as Record<string, unknown>;
      const hc = (existing.hackathonConfig || {}) as Record<string, unknown>;
      await db.runTransaction(async (tx) => {
        tx.update(eventRef, {
          hackathonConfig: { ...hc, judgingCriteria: criteria },
          updatedAt: new Date().toISOString(),
          updatedAtServer: FieldValue.serverTimestamp(),
        });
        writeAuditLogInTx(db, tx, {
          action: 'judge.rubric.update',
          actor: user,
          targetType: 'event',
          targetId: eventId,
          summary: `Updated judging rubric (${criteria.length} criteria) for "${eventId}"`,
        });
      });
      res.status(200).json({ ok: true, eventId, criteria });
    } catch {
      sendError(res, 500, 'RUBRIC_UPDATE_FAILED', 'Unable to update judging rubric.');
    }
    return;
  }

  // Branch B: toggle assignment active state
  const id = typeof body.id === 'string' ? body.id.trim() : '';
  if (!id || id.includes('/') || typeof body.active !== 'boolean') {
    sendError(res, 400, 'INVALID_REQUEST', 'Provide assignment id and boolean active.');
    return;
  }
  try {
    const db = getAdminDb();
    const ref = db.collection('eventJudges').doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      sendError(res, 404, 'ASSIGNMENT_NOT_FOUND', 'Judge assignment not found.');
      return;
    }
    await db.runTransaction(async (tx) => {
      tx.update(ref, { active: body.active, updatedAt: new Date().toISOString(), updatedAtServer: FieldValue.serverTimestamp() });
      writeAuditLogInTx(db, tx, {
        action: 'judge.assignment.toggle',
        actor: user,
        targetType: 'judge',
        targetId: id,
        summary: `Set judge assignment "${id}" active=${body.active}`,
        metadata: { active: body.active as boolean },
      });
    });
    res.status(200).json({ ok: true, id, active: body.active });
  } catch {
    sendError(res, 500, 'JUDGE_UPDATE_FAILED', 'Unable to update judge assignment.');
  }
});

const deleteAssignmentHandler = requireAdmin(async (req, res, user) => {
  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  const id = typeof rawId === 'string' ? rawId.trim() : '';
  if (!id || id.includes('/')) {
    sendError(res, 400, 'INVALID_ID', 'Valid assignment id required.');
    return;
  }
  try {
    const db = getAdminDb();
    const ref = db.collection('eventJudges').doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      sendError(res, 404, 'ASSIGNMENT_NOT_FOUND', 'Judge assignment not found.');
      return;
    }
    await db.runTransaction(async (tx) => {
      tx.delete(ref);
      writeAuditLogInTx(db, tx, {
        action: 'judge.unassign',
        actor: user,
        targetType: 'judge',
        targetId: id,
        summary: `Removed judge assignment "${id}"`,
      });
    });
    res.status(200).json({ ok: true, deletedId: id });
  } catch {
    sendError(res, 500, 'JUDGE_DELETE_FAILED', 'Unable to remove judge assignment.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (handleCors(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
  if (!requireMethod(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
  if (req.method === 'GET') await getJudgesHandler(req, res);
  else if (req.method === 'POST') await assignJudgeHandler(req, res);
  else if (req.method === 'PATCH') await patchRubricOrAssignmentHandler(req, res);
  else await deleteAssignmentHandler(req, res);
}
