// GET / POST / PATCH / DELETE /api/admin/mentors
// Admin-only management of mentor profiles & event assignments (organizers can GET).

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
import { cleanMultilineText, cleanText, validateHttpsUrl } from '../../_lib/validation.js';

const listHandler = requireOrganizerOrAdmin(async (_req, res) => {
  try {
    const db = getAdminDb();
    const snap = await db.collection('mentors').limit(100).get();
    const mentors = snap.docs.map((doc) => ({ id: doc.id, ...(doc.data() as Record<string, unknown>) }));
    res.status(200).json({ ok: true, mentors });
  } catch {
    sendError(res, 500, 'MENTORS_LIST_FAILED', 'Unable to load mentors.');
  }
});

const createHandler = requireAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }
  const name = cleanText(body.name, 100);
  const role = cleanText(body.role, 100);
  const company = cleanText(body.company, 100);
  const bio = cleanMultilineText(body.bio, 1200);
  const availability = cleanText(body.availability, 160);
  const imgCheck = validateHttpsUrl(body.imageUrl);
  const liCheck = validateHttpsUrl(body.linkedin);
  if (name.length < 2) {
    sendError(res, 400, 'INVALID_NAME', 'Mentor name is required.');
    return;
  }
  if (!imgCheck.ok) {
    sendError(res, 400, 'INVALID_IMAGE_URL', imgCheck.reason);
    return;
  }
  if (!liCheck.ok) {
    sendError(res, 400, 'INVALID_LINKEDIN_URL', liCheck.reason);
    return;
  }

  const expertise = Array.isArray(body.expertise)
    ? body.expertise.filter((e): e is string => typeof e === 'string' && e.trim().length > 0).map((e) => cleanText(e, 50)).slice(0, 12)
    : [];
  const eventIds = Array.isArray(body.eventIds)
    ? body.eventIds.filter((e): e is string => typeof e === 'string' && e.trim().length > 0).map((e) => e.trim()).slice(0, 20)
    : [];

  try {
    const db = getAdminDb();
    const docRef = db.collection('mentors').doc();
    const nowIso = new Date().toISOString();
    const mentor = {
      id: docRef.id,
      uid: typeof body.uid === 'string' && body.uid.trim() ? body.uid.trim() : null,
      name,
      role,
      company,
      bio,
      expertise,
      availability: availability || 'Flexible / On Request',
      imageUrl: imgCheck.url,
      linkedin: liCheck.url,
      eventIds,
      active: body.active !== false,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdAtServer: FieldValue.serverTimestamp(),
      updatedAtServer: FieldValue.serverTimestamp(),
    };
    await db.runTransaction(async (tx) => {
      tx.set(docRef, mentor);
      writeAuditLogInTx(db, tx, {
        action: 'mentor.create',
        actor: user,
        targetType: 'mentor',
        targetId: docRef.id,
        summary: `Added mentor "${name}"`,
        metadata: { active: mentor.active },
      });
    });
    res.status(201).json({ ok: true, mentor });
  } catch {
    sendError(res, 500, 'MENTOR_CREATE_FAILED', 'Unable to create mentor profile.');
  }
});

const patchHandler = requireAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body || typeof body.id !== 'string' || !body.id.trim() || body.id.includes('/')) {
    sendError(res, 400, 'INVALID_ID', 'A valid mentor id is required.');
    return;
  }
  const id = body.id.trim();
  const patch: Record<string, unknown> = {};
  if (body.name !== undefined) patch.name = cleanText(body.name, 100);
  if (body.role !== undefined) patch.role = cleanText(body.role, 100);
  if (body.company !== undefined) patch.company = cleanText(body.company, 100);
  if (body.bio !== undefined) patch.bio = cleanMultilineText(body.bio, 1200);
  if (body.availability !== undefined) patch.availability = cleanText(body.availability, 160);
  if (typeof body.active === 'boolean') patch.active = body.active;
  if (body.uid !== undefined) patch.uid = typeof body.uid === 'string' && body.uid.trim() ? body.uid.trim() : null;
  if (Array.isArray(body.expertise)) {
    patch.expertise = body.expertise.filter((e): e is string => typeof e === 'string' && e.trim().length > 0).map((e) => cleanText(e, 50)).slice(0, 12);
  }
  if (Array.isArray(body.eventIds)) {
    patch.eventIds = body.eventIds.filter((e): e is string => typeof e === 'string' && e.trim().length > 0).map((e) => e.trim()).slice(0, 20);
  }
  if (Object.keys(patch).length === 0) {
    sendError(res, 400, 'EMPTY_UPDATE', 'No fields provided to update.');
    return;
  }
  try {
    const db = getAdminDb();
    const ref = db.collection('mentors').doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      sendError(res, 404, 'MENTOR_NOT_FOUND', 'Mentor not found.');
      return;
    }
    const nowIso = new Date().toISOString();
    await db.runTransaction(async (tx) => {
      tx.update(ref, { ...patch, updatedAt: nowIso, updatedAtServer: FieldValue.serverTimestamp() });
      writeAuditLogInTx(db, tx, {
        action: 'mentor.update',
        actor: user,
        targetType: 'mentor',
        targetId: id,
        summary: `Updated mentor "${id}"`,
        metadata: { changedFields: Object.keys(patch).join(',') },
      });
    });
    res.status(200).json({ ok: true, mentor: { ...(snap.data() as Record<string, unknown>), ...patch, id, updatedAt: nowIso } });
  } catch {
    sendError(res, 500, 'MENTOR_UPDATE_FAILED', 'Unable to update mentor.');
  }
});

const deleteHandler = requireAdmin(async (req, res, user) => {
  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  const id = typeof rawId === 'string' ? rawId.trim() : '';
  if (!id || id.includes('/')) {
    sendError(res, 400, 'INVALID_ID', 'A valid mentor id is required.');
    return;
  }
  try {
    const db = getAdminDb();
    const ref = db.collection('mentors').doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      sendError(res, 404, 'MENTOR_NOT_FOUND', 'Mentor not found.');
      return;
    }
    await db.runTransaction(async (tx) => {
      tx.delete(ref);
      writeAuditLogInTx(db, tx, {
        action: 'mentor.delete',
        actor: user,
        targetType: 'mentor',
        targetId: id,
        summary: `Deleted mentor "${id}"`,
      });
    });
    res.status(200).json({ ok: true, deletedId: id });
  } catch {
    sendError(res, 500, 'MENTOR_DELETE_FAILED', 'Unable to delete mentor.');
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
