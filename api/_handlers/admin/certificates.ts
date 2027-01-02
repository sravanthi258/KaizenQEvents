// GET /api/admin/certificates[?eventId=<id>] — list issued certificates
// POST /api/admin/certificates — issue verified Participation / Winner / Runner-up certificate(s) (duplicate-proof!)
// PATCH /api/admin/certificates — revoke or restore a certificate with audit log

import crypto from 'node:crypto';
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
import { sendInAppNotification } from '../../_lib/notifications.js';
import { cleanText, isValidEventId } from '../../_lib/validation.js';

const ALLOWED_TYPES = ['participation', 'winner', 'runner_up'] as const;
const ALLOWED_TEMPLATES = ['classic', 'modern', 'winner_gold'] as const;

type CertType = (typeof ALLOWED_TYPES)[number];
type CertTemplate = (typeof ALLOWED_TEMPLATES)[number];

function generateCertId(eventId: string, type: CertType): string {
  const prefix = type === 'winner' ? 'WIN' : type === 'runner_up' ? 'RUN' : 'PRT';
  const cleanEvt = eventId.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'EVT';
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `KQE-${cleanEvt}-${prefix}-${rand}`;
}

const listHandler = requireOrganizerOrAdmin(async (req, res) => {
  const rawEventId = Array.isArray(req.query?.eventId) ? req.query.eventId[0] : req.query?.eventId;
  const eventId = typeof rawEventId === 'string' ? rawEventId.trim() : '';
  if (eventId && !isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'Invalid eventId.');
    return;
  }
  try {
    const db = getAdminDb();
    let query: FirebaseFirestore.Query = db.collection('certificates');
    if (eventId) query = query.where('eventId', '==', eventId);
    const snap = await query.limit(200).get();
    const certificates = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));
    res.status(200).json({ ok: true, certificates });
  } catch {
    sendError(res, 500, 'CERTIFICATES_LIST_FAILED', 'Unable to load certificates.');
  }
});

const issueHandler = requireAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }

  const eventId = typeof body.eventId === 'string' ? body.eventId.trim() : '';
  const uid = typeof body.uid === 'string' ? body.uid.trim() : '';
  const type = String(body.type || 'participation').toLowerCase() as CertType;
  const template = String(body.template || (type === 'participation' ? 'modern' : 'winner_gold')) as CertTemplate;
  const placementLabel = cleanText(body.placementLabel, 80);

  if (!isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'A valid eventId is required.');
    return;
  }
  if (!uid || uid.includes('/')) {
    sendError(res, 400, 'INVALID_UID', 'A valid recipient uid is required.');
    return;
  }
  if (!ALLOWED_TYPES.includes(type)) {
    sendError(res, 400, 'INVALID_TYPE', 'type must be participation, winner, or runner_up.');
    return;
  }
  if (!ALLOWED_TEMPLATES.includes(template)) {
    sendError(res, 400, 'INVALID_TEMPLATE', 'Invalid certificate template.');
    return;
  }

  try {
    const db = getAdminDb();
    const [eventSnap, regSnap, existingSnap] = await Promise.all([
      db.collection('events').doc(eventId).get(),
      db.collection('registrations').doc(`${eventId}_${uid}`).get(),
      db
        .collection('certificates')
        .where('eventId', '==', eventId)
        .limit(300)
        .get(),
    ]);

    if (!eventSnap.exists) {
      sendError(res, 404, 'EVENT_NOT_FOUND', 'Event not found.');
      return;
    }
    if (!regSnap.exists || (regSnap.data() as Record<string, unknown>).status === 'cancelled') {
      sendError(
        res,
        409,
        'NO_VERIFIED_REGISTRATION',
        'Recipient must have an active verified registration for this event.'
      );
      return;
    }

    // Duplicate certificate prevention (same eventId + uid + type + not revoked)
    const duplicate = existingSnap.docs.find((d) => {
      const data = d.data() as Record<string, unknown>;
      return data.uid === uid && data.type === type && data.revoked !== true;
    });
    if (duplicate) {
      sendError(
        res,
        409,
        'DUPLICATE_CERTIFICATE',
        `An active ${type} certificate already exists for this recipient (${duplicate.id}).`
      );
      return;
    }

    // For winner/runner_up certificates, verify published/approved result exists
    if (type === 'winner' || type === 'runner_up') {
      const resultSnap = await db.collection('results').doc(eventId).get();
      if (!resultSnap.exists || (resultSnap.data() as Record<string, unknown>).approved !== true) {
        sendError(
          res,
          409,
          'RESULTS_NOT_APPROVED',
          'Winner and runner-up certificates require approved event results.'
        );
        return;
      }
    }

    const eventData = eventSnap.data() as Record<string, unknown>;
    const regData = regSnap.data() as Record<string, unknown>;
    const recipientName =
      cleanText(body.recipientName, 120) || String(regData.fullName || regData.email || 'Participant');
    const eventTitle = String(eventData.title || eventId);
    const certificateId = generateCertId(eventId, type);
    const nowIso = new Date().toISOString();

    const record = {
      certificateId,
      eventId,
      eventTitle,
      uid,
      recipientName,
      recipientEmail: String(regData.email || ''),
      type,
      placementLabel:
        placementLabel ||
        (type === 'winner' ? 'Winner — 1st Place' : type === 'runner_up' ? 'Runner-Up' : 'Participation'),
      template,
      issuedAt: nowIso,
      issuedBy: user.uid,
      revoked: false,
      revokedAt: null,
      verificationUrl: `/verify?cert=${encodeURIComponent(certificateId)}`,
      createdAtServer: FieldValue.serverTimestamp(),
    };

    await db.runTransaction(async (tx) => {
      tx.set(db.collection('certificates').doc(certificateId), record);
      writeAuditLogInTx(db, tx, {
        action: 'certificate.issue',
        actor: user,
        targetType: 'certificate',
        targetId: certificateId,
        summary: `Issued ${type} certificate "${certificateId}" to ${recipientName} for ${eventId}`,
        metadata: { eventId, uid, type },
      });
    });

    await sendInAppNotification(db, {
      uid,
      title: `Certificate Issued — ${eventTitle}`,
      message: `Your ${type.replace('_', ' ')} certificate (${certificateId}) is ready to download from your Dashboard!`,
      category: 'certificate',
      link: '/dashboard',
    });

    res.status(201).json({ ok: true, certificate: record });
  } catch {
    sendError(res, 500, 'CERTIFICATE_ISSUE_FAILED', 'Unable to issue certificate.');
  }
});

const patchHandler = requireAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  const certificateId = typeof body?.certificateId === 'string' ? body.certificateId.trim() : '';
  if (!certificateId || certificateId.includes('/') || typeof body?.revoked !== 'boolean') {
    sendError(res, 400, 'INVALID_REQUEST', 'Provide certificateId and boolean revoked.');
    return;
  }
  try {
    const db = getAdminDb();
    const ref = db.collection('certificates').doc(certificateId);
    const snap = await ref.get();
    if (!snap.exists) {
      sendError(res, 404, 'CERTIFICATE_NOT_FOUND', 'Certificate not found.');
      return;
    }
    const nowIso = new Date().toISOString();
    await db.runTransaction(async (tx) => {
      tx.update(ref, {
        revoked: body.revoked,
        revokedAt: body.revoked ? nowIso : null,
        updatedAtServer: FieldValue.serverTimestamp(),
      });
      writeAuditLogInTx(db, tx, {
        action: body.revoked ? 'certificate.revoke' : 'certificate.restore',
        actor: user,
        targetType: 'certificate',
        targetId: certificateId,
        summary: `${body.revoked ? 'Revoked' : 'Restored'} certificate "${certificateId}"`,
        metadata: { revoked: body.revoked as boolean },
      });
    });
    res.status(200).json({ ok: true, certificateId, revoked: body.revoked });
  } catch {
    sendError(res, 500, 'CERTIFICATE_UPDATE_FAILED', 'Unable to update certificate.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (handleCors(req, res, ['GET', 'POST', 'PATCH'])) return;
  if (!requireMethod(req, res, ['GET', 'POST', 'PATCH'])) return;
  if (req.method === 'GET') await listHandler(req, res);
  else if (req.method === 'POST') await issueHandler(req, res);
  else await patchHandler(req, res);
}
