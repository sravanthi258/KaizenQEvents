// GET /api/admin/announcements — organizer/admin list of all announcements (drafts + published)
// POST /api/admin/announcements — admin-only create announcement with validation & audit log
// PATCH /api/admin/announcements — admin-only update/publish/pin announcement with audit log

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
import { cleanMultilineText, cleanText, isValidEventId } from '../../_lib/validation.js';

const ALLOWED_SCOPES = ['general', 'event'] as const;
const ALLOWED_PRIORITIES = ['normal', 'important'] as const;

type AnnouncementScope = (typeof ALLOWED_SCOPES)[number];
type AnnouncementPriority = (typeof ALLOWED_PRIORITIES)[number];

function isValidAnnouncementId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(value.trim());
}

const listAnnouncementsHandler = requireOrganizerOrAdmin(async (req, res) => {
  try {
    const rawEventId = Array.isArray(req.query?.eventId) ? req.query.eventId[0] : req.query?.eventId;
    const eventId = typeof rawEventId === 'string' ? rawEventId.trim() : '';
    const rawLimit = Number(Array.isArray(req.query?.limit) ? req.query.limit[0] : req.query?.limit);
    const pageLimit =
      Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(100, Math.floor(rawLimit)) : 50;

    const db = getAdminDb();
    let ref: FirebaseFirestore.Query = db.collection('announcements');
    if (eventId) {
      if (!isValidEventId(eventId)) {
        sendError(res, 400, 'INVALID_EVENT_ID', 'Invalid eventId filter.');
        return;
      }
      ref = ref.where('eventId', '==', eventId);
    }

    const snap = await ref.limit(pageLimit).get();
    const announcements = snap.docs
      .map((doc): Record<string, unknown> => ({
        id: doc.id,
        ...(doc.data() as Record<string, unknown>),
      }))
      .sort((a, b) => {
        const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
        if (pinDiff !== 0) return pinDiff;
        const timeA = typeof a.updatedAt === 'string' ? Date.parse(a.updatedAt) : 0;
        const timeB = typeof b.updatedAt === 'string' ? Date.parse(b.updatedAt) : 0;
        return timeB - timeA;
      });

    res.status(200).json({ ok: true, announcements });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Announcements service is not configured.');
      return;
    }
    sendError(res, 500, 'ANNOUNCEMENTS_LIST_FAILED', 'Unable to load announcements right now.');
  }
});

type MutateOutcome =
  | { kind: 'ok'; status: number; announcement: Record<string, unknown> }
  | { kind: 'error'; status: number; code: string; message: string };

const createAnnouncementHandler = requireAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }

  const title = cleanText(body.title, 140);
  if (title.length < 3) {
    sendError(res, 400, 'INVALID_TITLE', 'Announcement title must be at least 3 characters.');
    return;
  }

  const messageBody = cleanMultilineText(body.body, 3000);
  if (messageBody.length < 5) {
    sendError(res, 400, 'INVALID_ANNOUNCEMENT_BODY', 'Announcement message must be at least 5 characters.');
    return;
  }

  const scope = String(body.scope || 'general') as AnnouncementScope;
  if (!ALLOWED_SCOPES.includes(scope)) {
    sendError(res, 400, 'INVALID_SCOPE', 'Scope must be "general" or "event".');
    return;
  }

  let eventId: string | null = null;
  if (scope === 'event') {
    if (!isValidEventId(body.eventId)) {
      sendError(res, 400, 'INVALID_EVENT_ID', 'A valid eventId is required for event announcements.');
      return;
    }
    eventId = body.eventId.trim();
  }

  const priority = String(body.priority || 'normal') as AnnouncementPriority;
  if (!ALLOWED_PRIORITIES.includes(priority)) {
    sendError(res, 400, 'INVALID_PRIORITY', 'Priority must be "normal" or "important".');
    return;
  }

  if (typeof body.published !== 'boolean') {
    sendError(res, 400, 'INVALID_PUBLISHED', 'Explicit boolean "published" flag is required.');
    return;
  }
  const pinned = Boolean(body.pinned);

  try {
    const db = getAdminDb();
    const docRef = db.collection('announcements').doc();

    const outcome = await db.runTransaction<MutateOutcome>(async (tx) => {
      if (eventId) {
        const eventSnap = await tx.get(db.collection('events').doc(eventId));
        if (!eventSnap.exists) {
          return {
            kind: 'error',
            status: 404,
            code: 'EVENT_NOT_FOUND',
            message: `Event "${eventId}" not found.`,
          };
        }
      }

      const nowIso = new Date().toISOString();
      const docData: Record<string, unknown> = {
        id: docRef.id,
        title,
        body: messageBody,
        scope,
        eventId,
        priority,
        pinned,
        published: body.published,
        createdBy: user.uid,
        createdByEmail: user.email || '',
        createdAt: nowIso,
        updatedAt: nowIso,
        createdAtServer: FieldValue.serverTimestamp(),
        updatedAtServer: FieldValue.serverTimestamp(),
      };

      tx.set(docRef, docData);
      writeAuditLogInTx(db, tx, {
        action: 'announcement.create',
        actor: user,
        targetType: 'announcement',
        targetId: docRef.id,
        summary: `Created ${scope} announcement "${title}" (published=${body.published})`,
        metadata: {
          scope,
          published: Boolean(body.published),
          pinned,
          priority,
          ...(eventId ? { eventId } : {}),
        },
      });

      return { kind: 'ok', status: 201, announcement: docData };
    });

    if (outcome.kind === 'error') {
      sendError(res, outcome.status, outcome.code, outcome.message);
      return;
    }

    // GET /api/announcements reads live with no-store so updates propagate immediately across instances.
    res.status(outcome.status).json({ ok: true, announcement: outcome.announcement });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Announcements service is not configured.');
      return;
    }
    sendError(res, 500, 'ANNOUNCEMENT_CREATE_FAILED', 'Unable to create announcement right now.');
  }
});

const updateAnnouncementHandler = requireAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }

  if (!isValidAnnouncementId(body.id)) {
    sendError(res, 400, 'INVALID_ANNOUNCEMENT_ID', 'A valid announcement id is required.');
    return;
  }
  const announcementId = body.id.trim();

  const patch: Record<string, unknown> = {};
  const changedKeys: string[] = [];

  if (body.title !== undefined) {
    const title = cleanText(body.title, 140);
    if (title.length < 3) {
      sendError(res, 400, 'INVALID_TITLE', 'Announcement title must be at least 3 characters.');
      return;
    }
    patch.title = title;
    changedKeys.push('title');
  }
  if (body.body !== undefined) {
    const messageBody = cleanMultilineText(body.body, 3000);
    if (messageBody.length < 5) {
      sendError(res, 400, 'INVALID_ANNOUNCEMENT_BODY', 'Announcement message must be at least 5 characters.');
      return;
    }
    patch.body = messageBody;
    changedKeys.push('body');
  }
  if (body.priority !== undefined) {
    if (!ALLOWED_PRIORITIES.includes(body.priority as AnnouncementPriority)) {
      sendError(res, 400, 'INVALID_PRIORITY', 'Priority must be "normal" or "important".');
      return;
    }
    patch.priority = body.priority;
    changedKeys.push('priority');
  }
  if (body.pinned !== undefined) {
    if (typeof body.pinned !== 'boolean') {
      sendError(res, 400, 'INVALID_PINNED', '"pinned" must be a boolean.');
      return;
    }
    patch.pinned = body.pinned;
    changedKeys.push('pinned');
  }
  if (body.published !== undefined) {
    if (typeof body.published !== 'boolean') {
      sendError(res, 400, 'INVALID_PUBLISHED', '"published" must be a boolean.');
      return;
    }
    patch.published = body.published;
    changedKeys.push('published');
  }
  if (body.scope !== undefined) {
    if (!ALLOWED_SCOPES.includes(body.scope as AnnouncementScope)) {
      sendError(res, 400, 'INVALID_SCOPE', 'Scope must be "general" or "event".');
      return;
    }
    patch.scope = body.scope;
    changedKeys.push('scope');
    if (body.scope === 'general') {
      patch.eventId = null;
      changedKeys.push('eventId');
    }
  }
  if (body.eventId !== undefined && patch.scope !== 'general') {
    if (body.eventId === null || body.eventId === '') {
      patch.eventId = null;
    } else if (!isValidEventId(body.eventId)) {
      sendError(res, 400, 'INVALID_EVENT_ID', 'Invalid eventId.');
      return;
    } else {
      patch.eventId = body.eventId.trim();
    }
    changedKeys.push('eventId');
  }

  if (changedKeys.length === 0) {
    sendError(res, 400, 'EMPTY_UPDATE', 'No valid fields provided to update.');
    return;
  }

  try {
    const db = getAdminDb();
    const docRef = db.collection('announcements').doc(announcementId);

    const outcome = await db.runTransaction<MutateOutcome>(async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists) {
        return {
          kind: 'error',
          status: 404,
          code: 'ANNOUNCEMENT_NOT_FOUND',
          message: 'Announcement not found.',
        };
      }
      const current = snap.data() as Record<string, unknown>;
      const nextScope = String(patch.scope !== undefined ? patch.scope : current.scope || 'general');
      const nextEventId =
        patch.eventId !== undefined ? patch.eventId : current.eventId ?? null;

      if (nextScope === 'event' && (typeof nextEventId !== 'string' || !nextEventId)) {
        return {
          kind: 'error',
          status: 400,
          code: 'INVALID_EVENT_ID',
          message: 'An eventId is required when scope is "event".',
        };
      }
      if (nextScope === 'event' && typeof nextEventId === 'string' && nextEventId !== current.eventId) {
        const eventSnap = await tx.get(db.collection('events').doc(nextEventId));
        if (!eventSnap.exists) {
          return {
            kind: 'error',
            status: 404,
            code: 'EVENT_NOT_FOUND',
            message: `Event "${nextEventId}" not found.`,
          };
        }
      }

      const nowIso = new Date().toISOString();
      tx.update(docRef, {
        ...patch,
        updatedAt: nowIso,
        updatedAtServer: FieldValue.serverTimestamp(),
      });

      writeAuditLogInTx(db, tx, {
        action: 'announcement.update',
        actor: user,
        targetType: 'announcement',
        targetId: announcementId,
        summary: `Updated announcement "${announcementId}" fields: ${changedKeys.join(', ')}`,
        metadata: {
          changedFields: changedKeys.join(','),
          ...(patch.published !== undefined ? { published: Boolean(patch.published) } : {}),
        },
      });

      return {
        kind: 'ok',
        status: 200,
        announcement: { ...current, ...patch, id: announcementId, updatedAt: nowIso },
      };
    });

    if (outcome.kind === 'error') {
      sendError(res, outcome.status, outcome.code, outcome.message);
      return;
    }

    // GET /api/announcements reads live with no-store so updates propagate immediately across instances.
    res.status(outcome.status).json({ ok: true, announcement: outcome.announcement });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Announcements service is not configured.');
      return;
    }
    sendError(res, 500, 'ANNOUNCEMENT_UPDATE_FAILED', 'Unable to update announcement right now.');
  }
});

const deleteAnnouncementHandler = requireAdmin(async (req, res, user) => {
  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  const announcementId = typeof rawId === 'string' ? rawId.trim() : '';
  if (!isValidAnnouncementId(announcementId)) {
    sendError(res, 400, 'INVALID_ANNOUNCEMENT_ID', 'A valid announcement id is required.');
    return;
  }
  try {
    const db = getAdminDb();
    const docRef = db.collection('announcements').doc(announcementId);
    const snap = await docRef.get();
    if (!snap.exists) {
      sendError(res, 404, 'ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.');
      return;
    }
    const title = String((snap.data() as Record<string, unknown>).title || announcementId);
    await db.runTransaction(async (tx) => {
      tx.delete(docRef);
      writeAuditLogInTx(db, tx, {
        action: 'announcement.delete',
        actor: user,
        targetType: 'announcement',
        targetId: announcementId,
        summary: `Deleted announcement "${title}" (${announcementId})`,
      });
    });
    res.status(200).json({ ok: true, deletedId: announcementId });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Announcements service is not configured.');
      return;
    }
    sendError(res, 500, 'ANNOUNCEMENT_DELETE_FAILED', 'Unable to delete announcement right now.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);

  if (handleCors(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) {
    return;
  }
  if (!requireMethod(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) {
    return;
  }

  if (req.method === 'GET') {
    await listAnnouncementsHandler(req, res);
    return;
  }
  if (req.method === 'POST') {
    await createAnnouncementHandler(req, res);
    return;
  }
  if (req.method === 'DELETE') {
    await deleteAnnouncementHandler(req, res);
    return;
  }
  await updateAnnouncementHandler(req, res);
}
