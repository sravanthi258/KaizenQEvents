// GET /api/hackathons/mentor-requests?eventId=<id> — student own requests; mentor/admin assigned/all requests
// POST /api/hackathons/mentor-requests — authenticated student creates a mentor support request
// PATCH /api/hackathons/mentor-requests — approve/reject/resolve (mentor/admin) or add reply (student/mentor/admin)

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { FieldValue } from 'firebase-admin/firestore';
import { requireAuth } from '../../_lib/authMiddleware.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  readJsonBody,
  requireMethod,
  sendError,
} from '../../_lib/http.js';
import { sendInAppNotification } from '../../_lib/notifications.js';
import { enforceRateLimit } from '../../_lib/rateLimit.js';
import { cleanMultilineText, cleanText, isValidEventId } from '../../_lib/validation.js';

const ALLOWED_STATUSES = ['pending', 'approved', 'rejected', 'resolved'] as const;
type MentorRequestStatus = (typeof ALLOWED_STATUSES)[number];

function qp(req: VercelRequest, key: string): string {
  const raw = req.query?.[key];
  return (Array.isArray(raw) ? String(raw[0] || '') : typeof raw === 'string' ? raw : '').trim();
}

const getRequestsHandler = requireAuth(async (req, res, user) => {
  const eventId = qp(req, 'eventId');
  if (eventId && !isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'Invalid eventId.');
    return;
  }

  try {
    const db = getAdminDb();
    let query: FirebaseFirestore.Query = db.collection('mentorRequests');
    if (eventId) {
      query = query.where('eventId', '==', eventId);
    }
    if (!user.isAdmin && !user.isOrganizer && !user.isMentor) {
      query = query.where('studentUid', '==', user.uid);
    }
    const snap = await query.limit(100).get();
    const rawRequests: Record<string, unknown>[] = snap.docs.map((doc) => ({
      id: doc.id,
      ...(doc.data() as Record<string, unknown>),
    }));
    const requests = rawRequests.filter((r) => {
      if (user.isAdmin || user.isOrganizer) return true;
      if (user.isMentor) {
        return (
          r.studentUid === user.uid ||
          r.mentorUid === user.uid ||
          r.mentorUid === null ||
          r.mentorUid === undefined
        );
      }
      return r.studentUid === user.uid;
    });
    requests.sort((a, b) => Date.parse(String(b.updatedAt || '')) - Date.parse(String(a.updatedAt || '')));

    res.status(200).json({ ok: true, requests });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Mentor request service is not configured.');
      return;
    }
    sendError(res, 500, 'MENTOR_REQUESTS_FAILED', 'Unable to load mentor requests.');
  }
});

const createRequestHandler = requireAuth(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }
  const eventId = typeof body.eventId === 'string' ? body.eventId.trim() : '';
  const mentorId = typeof body.mentorId === 'string' ? body.mentorId.trim() : '';
  const topic = cleanText(body.topic, 120);
  const message = cleanMultilineText(body.message, 2000);
  const preferredSlot = cleanText(body.preferredSlot, 100);

  if (!isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'A valid eventId is required.');
    return;
  }
  if (!mentorId || mentorId.includes('/')) {
    sendError(res, 400, 'INVALID_MENTOR_ID', 'A valid mentorId is required.');
    return;
  }
  if (topic.length < 3) {
    sendError(res, 400, 'INVALID_TOPIC', 'Topic must be at least 3 characters.');
    return;
  }
  if (message.length < 10) {
    sendError(res, 400, 'INVALID_MESSAGE', 'Please describe your question (at least 10 characters).');
    return;
  }

  try {
    const db = getAdminDb();
    const [mentorSnap, membershipSnap] = await Promise.all([
      db.collection('mentors').doc(mentorId).get(),
      db.collection('teamMemberships').doc(`${eventId}_${user.uid}`).get(),
    ]);

    if (!mentorSnap.exists) {
      sendError(res, 404, 'MENTOR_NOT_FOUND', 'Mentor profile not found.');
      return;
    }
    const mentor = mentorSnap.data() as Record<string, unknown>;
    if (mentor.active !== true) {
      sendError(res, 409, 'MENTOR_INACTIVE', 'This mentor is currently unavailable.');
      return;
    }

    let teamId: string | null = null;
    let teamName: string | null = null;
    if (membershipSnap.exists) {
      const mData = membershipSnap.data() as Record<string, unknown>;
      teamId = typeof mData.teamId === 'string' ? mData.teamId : null;
      if (teamId) {
        const teamSnap = await db.collection('teams').doc(teamId).get();
        if (teamSnap.exists) {
          teamName = String((teamSnap.data() as Record<string, unknown>).teamName || '');
        }
      }
    }

    const nowIso = new Date().toISOString();
    const docRef = db.collection('mentorRequests').doc();
    const studentName =
      cleanText(user.claims.name, 100) || (user.email ? user.email.split('@')[0] : 'Student');

    const record = {
      id: docRef.id,
      eventId,
      mentorId,
      mentorName: String(mentor.name || 'Mentor'),
      mentorUid: typeof mentor.uid === 'string' ? mentor.uid : null,
      teamId,
      teamName,
      studentUid: user.uid,
      studentName,
      topic,
      message,
      preferredSlot,
      status: 'pending' as MentorRequestStatus,
      replies: [],
      createdAt: nowIso,
      updatedAt: nowIso,
      createdAtServer: FieldValue.serverTimestamp(),
      updatedAtServer: FieldValue.serverTimestamp(),
    };

    await docRef.set(record);

    if (record.mentorUid) {
      await sendInAppNotification(db, {
        uid: record.mentorUid,
        title: `New mentor request: ${topic}`,
        message: `${studentName} requested guidance for ${eventId}.`,
        category: 'mentor',
        link: `/events/${eventId}/team`,
      });
    }

    res.status(201).json({ ok: true, request: record });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Mentor request service is not configured.');
      return;
    }
    sendError(res, 500, 'MENTOR_REQUEST_CREATE_FAILED', 'Unable to submit mentor request.');
  }
});

const patchRequestHandler = requireAuth(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }
  const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
  if (!requestId || requestId.includes('/')) {
    sendError(res, 400, 'INVALID_REQUEST_ID', 'A valid requestId is required.');
    return;
  }

  const nextStatus = typeof body.status === 'string' ? body.status.trim().toLowerCase() : '';
  const replyText = cleanMultilineText(body.reply, 1500);

  if (!nextStatus && replyText.length < 2) {
    sendError(res, 400, 'EMPTY_UPDATE', 'Provide a status update or reply message.');
    return;
  }
  if (nextStatus && !ALLOWED_STATUSES.includes(nextStatus as MentorRequestStatus)) {
    sendError(res, 400, 'INVALID_STATUS', 'Status must be pending, approved, rejected, or resolved.');
    return;
  }

  try {
    const db = getAdminDb();
    const docRef = db.collection('mentorRequests').doc(requestId);
    const snap = await docRef.get();
    if (!snap.exists) {
      sendError(res, 404, 'REQUEST_NOT_FOUND', 'Mentor request not found.');
      return;
    }
    const existing = snap.data() as Record<string, unknown>;
    const isOwner = existing.studentUid === user.uid;
    const isAssignedMentor =
      user.isMentor &&
      (existing.mentorUid === user.uid || existing.mentorUid === null || existing.mentorUid === undefined);
    const isStaff = user.isAdmin || user.isOrganizer || isAssignedMentor;

    if (!isOwner && !isStaff) {
      sendError(res, 403, 'AUTH_FORBIDDEN', 'You do not have access to this mentor request.');
      return;
    }
    if (nextStatus && !isStaff) {
      sendError(res, 403, 'MENTOR_OR_ADMIN_ONLY', 'Only mentors or admins can update request status.');
      return;
    }

    const nowIso = new Date().toISOString();
    const replies = Array.isArray(existing.replies)
      ? [...(existing.replies as Record<string, unknown>[])]
      : [];

    if (replyText.length >= 2) {
      replies.push({
        id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        authorUid: user.uid,
        authorName: cleanText(user.claims.name, 80) || (user.email ? user.email.split('@')[0] : 'User'),
        authorRole: user.isAdmin ? 'admin' : user.isMentor || user.isOrganizer ? 'mentor' : 'student',
        message: replyText,
        createdAt: nowIso,
      });
    }

    const patch: Record<string, unknown> = {
      replies,
      updatedAt: nowIso,
      updatedAtServer: FieldValue.serverTimestamp(),
    };
    if (nextStatus) {
      patch.status = nextStatus;
    }

    await docRef.update(patch);

    // Notify counterparty
    const notifyUid = isOwner
      ? (typeof existing.mentorUid === 'string' ? existing.mentorUid : '')
      : String(existing.studentUid || '');
    if (notifyUid) {
      await sendInAppNotification(db, {
        uid: notifyUid,
        title: nextStatus
          ? `Mentor request ${nextStatus}: ${String(existing.topic || '')}`
          : `New reply on mentor request: ${String(existing.topic || '')}`,
        message: replyText ? replyText.slice(0, 140) : `Status updated to ${nextStatus}.`,
        category: 'mentor',
        link: `/events/${String(existing.eventId || '')}/team`,
      });
    }

    res.status(200).json({ ok: true, request: { ...existing, ...patch, id: requestId } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Mentor request service is not configured.');
      return;
    }
    sendError(res, 500, 'MENTOR_REQUEST_UPDATE_FAILED', 'Unable to update mentor request.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (handleCors(req, res, ['GET', 'POST', 'PATCH'])) return;
  if (!requireMethod(req, res, ['GET', 'POST', 'PATCH'])) return;
  if (!enforceRateLimit(req, res, { name: 'mentor_requests', limit: 40, windowMs: 60_000 })) return;

  if (req.method === 'GET') {
    await getRequestsHandler(req, res);
    return;
  }
  if (req.method === 'POST') {
    await createRequestHandler(req, res);
    return;
  }
  await patchRequestHandler(req, res);
}
