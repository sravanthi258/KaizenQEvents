// GET / POST / PATCH / DELETE /api/admin/resources
// Admin-only management of learning resources (organizers can GET).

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
import { cleanMultilineText, cleanText, isValidEventId, validateHttpsUrl } from '../../_lib/validation.js';

const ALLOWED_CATEGORIES = ['guide', 'pdf', 'video', 'documentation', 'template', 'dataset', 'other'];

const listHandler = requireOrganizerOrAdmin(async (req, res) => {
  const rawEventId = Array.isArray(req.query?.eventId) ? req.query.eventId[0] : req.query?.eventId;
  const eventId = typeof rawEventId === 'string' ? rawEventId.trim() : '';
  if (eventId && !isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'Invalid eventId.');
    return;
  }
  try {
    const db = getAdminDb();
    let query: FirebaseFirestore.Query = db.collection('resources');
    if (eventId) query = query.where('eventId', '==', eventId);
    const snap = await query.limit(100).get();
    const resources = snap.docs.map((doc) => ({ id: doc.id, ...(doc.data() as Record<string, unknown>) }));
    res.status(200).json({ ok: true, resources });
  } catch {
    sendError(res, 500, 'RESOURCES_LIST_FAILED', 'Unable to load resources.');
  }
});

const createHandler = requireAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }
  const eventId = typeof body.eventId === 'string' ? body.eventId.trim() : '';
  const title = cleanText(body.title, 140);
  const description = cleanMultilineText(body.description, 1000);
  const category = String(body.category || 'guide').trim().toLowerCase();
  const urlCheck = validateHttpsUrl(body.url, { required: true });
  const tags = Array.isArray(body.tags)
    ? body.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).map((t) => cleanText(t, 40)).slice(0, 10)
    : [];

  if (!isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'A valid eventId is required.');
    return;
  }
  if (title.length < 3) {
    sendError(res, 400, 'INVALID_TITLE', 'Resource title must be at least 3 characters.');
    return;
  }
  if (!ALLOWED_CATEGORIES.includes(category)) {
    sendError(res, 400, 'INVALID_CATEGORY', 'Unsupported resource category.');
    return;
  }
  if (!urlCheck.ok) {
    sendError(res, 400, 'INVALID_URL', urlCheck.reason);
    return;
  }

  try {
    const db = getAdminDb();
    const docRef = db.collection('resources').doc();
    const nowIso = new Date().toISOString();
    const resource = {
      id: docRef.id,
      eventId,
      title,
      description,
      category,
      url: urlCheck.url,
      tags,
      published: body.published !== false,
      pinned: body.pinned === true,
      createdBy: user.uid,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdAtServer: FieldValue.serverTimestamp(),
      updatedAtServer: FieldValue.serverTimestamp(),
    };
    await db.runTransaction(async (tx) => {
      tx.set(docRef, resource);
      writeAuditLogInTx(db, tx, {
        action: 'resource.create',
        actor: user,
        targetType: 'resource',
        targetId: docRef.id,
        summary: `Created resource "${title}" for ${eventId}`,
        metadata: { eventId, category, published: resource.published },
      });
    });
    res.status(201).json({ ok: true, resource });
  } catch {
    sendError(res, 500, 'RESOURCE_CREATE_FAILED', 'Unable to create resource.');
  }
});

const patchHandler = requireAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body || typeof body.id !== 'string' || !body.id.trim() || body.id.includes('/')) {
    sendError(res, 400, 'INVALID_ID', 'A valid resource id is required.');
    return;
  }
  const id = body.id.trim();
  const patch: Record<string, unknown> = {};
  if (body.title !== undefined) patch.title = cleanText(body.title, 140);
  if (body.description !== undefined) patch.description = cleanMultilineText(body.description, 1000);
  if (body.category !== undefined) {
    const cat = String(body.category).toLowerCase();
    if (!ALLOWED_CATEGORIES.includes(cat)) {
      sendError(res, 400, 'INVALID_CATEGORY', 'Unsupported resource category.');
      return;
    }
    patch.category = cat;
  }
  if (body.url !== undefined) {
    const check = validateHttpsUrl(body.url, { required: true });
    if (!check.ok) {
      sendError(res, 400, 'INVALID_URL', check.reason);
      return;
    }
    patch.url = check.url;
  }
  if (typeof body.published === 'boolean') patch.published = body.published;
  if (typeof body.pinned === 'boolean') patch.pinned = body.pinned;
  if (Array.isArray(body.tags)) {
    patch.tags = body.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).map((t) => cleanText(t, 40)).slice(0, 10);
  }
  if (Object.keys(patch).length === 0) {
    sendError(res, 400, 'EMPTY_UPDATE', 'No fields provided to update.');
    return;
  }

  try {
    const db = getAdminDb();
    const ref = db.collection('resources').doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      sendError(res, 404, 'RESOURCE_NOT_FOUND', 'Resource not found.');
      return;
    }
    const nowIso = new Date().toISOString();
    await db.runTransaction(async (tx) => {
      tx.update(ref, { ...patch, updatedAt: nowIso, updatedAtServer: FieldValue.serverTimestamp() });
      writeAuditLogInTx(db, tx, {
        action: 'resource.update',
        actor: user,
        targetType: 'resource',
        targetId: id,
        summary: `Updated resource "${id}"`,
        metadata: { changedFields: Object.keys(patch).join(',') },
      });
    });
    res.status(200).json({ ok: true, resource: { ...(snap.data() as Record<string, unknown>), ...patch, id, updatedAt: nowIso } });
  } catch {
    sendError(res, 500, 'RESOURCE_UPDATE_FAILED', 'Unable to update resource.');
  }
});

const deleteHandler = requireAdmin(async (req, res, user) => {
  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  const id = typeof rawId === 'string' ? rawId.trim() : '';
  if (!id || id.includes('/')) {
    sendError(res, 400, 'INVALID_ID', 'A valid resource id is required.');
    return;
  }
  try {
    const db = getAdminDb();
    const ref = db.collection('resources').doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      sendError(res, 404, 'RESOURCE_NOT_FOUND', 'Resource not found.');
      return;
    }
    await db.runTransaction(async (tx) => {
      tx.delete(ref);
      writeAuditLogInTx(db, tx, {
        action: 'resource.delete',
        actor: user,
        targetType: 'resource',
        targetId: id,
        summary: `Deleted resource "${id}"`,
      });
    });
    res.status(200).json({ ok: true, deletedId: id });
  } catch {
    sendError(res, 500, 'RESOURCE_DELETE_FAILED', 'Unable to delete resource.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (handleCors(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
  if (!requireMethod(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
  if (req.method === 'GET') await listHandler(req, res);
  else if (req.method === 'POST') await createHandler(req, res);
  else if (req.method === 'PATCH') await patchHandler(req, res);
  else await deleteHandler(req, res);
}
