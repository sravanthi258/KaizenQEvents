// GET /api/admin/coupons — admin-only coupon list
// POST /api/admin/coupons — admin-only create coupon with strict validation & audit log
// PATCH /api/admin/coupons — admin-only update coupon (`active`, `maxUses`, `expiresAt`, `eventIds`)

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { FieldValue } from 'firebase-admin/firestore';
import { writeAuditLogInTx } from '../../_lib/audit.js';
import { requireAdmin } from '../../_lib/authMiddleware.js';
import { normalizeCouponCode } from '../../_lib/coupons.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  readJsonBody,
  requireMethod,
  sendError,
} from '../../_lib/http.js';

type CouponOutcome =
  | { kind: 'ok'; status: number; coupon: Record<string, unknown> }
  | { kind: 'error'; status: number; code: string; message: string };

const listCouponsHandler = requireAdmin(async (req, res) => {
  try {
    const rawLimit = Number(Array.isArray(req.query?.limit) ? req.query.limit[0] : req.query?.limit);
    const pageLimit =
      Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(100, Math.floor(rawLimit)) : 50;

    const db = getAdminDb();
    const snap = await db.collection('coupons').limit(pageLimit).get();
    const coupons = snap.docs.map((doc) => ({ code: doc.id, ...doc.data() }));
    res.status(200).json({ ok: true, coupons });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Coupon admin service is not configured.');
      return;
    }
    sendError(res, 500, 'COUPONS_LIST_FAILED', 'Unable to list coupons right now.');
  }
});

const createCouponHandler = requireAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }

  const code = normalizeCouponCode(body.code);
  if (code.length < 3 || code.length > 32) {
    sendError(res, 400, 'INVALID_COUPON_CODE', 'Coupon code must be 3-32 alphanumeric characters.');
    return;
  }

  const discountType = body.discountType;
  if (discountType !== 'percent' && discountType !== 'flat') {
    sendError(res, 400, 'INVALID_DISCOUNT_TYPE', 'discountType must be "percent" or "flat".');
    return;
  }

  const discountValue = Number(body.discountValue);
  if (!Number.isFinite(discountValue) || discountValue <= 0) {
    sendError(res, 400, 'INVALID_DISCOUNT_VALUE', 'discountValue must be greater than 0.');
    return;
  }
  if (discountType === 'percent' && discountValue > 100) {
    sendError(res, 400, 'INVALID_DISCOUNT_VALUE', 'Percent discount cannot exceed 100.');
    return;
  }

  const maxUses =
    body.maxUses !== undefined && body.maxUses !== null && body.maxUses !== ''
      ? Math.floor(Number(body.maxUses))
      : null;
  if (maxUses !== null && (!Number.isFinite(maxUses) || maxUses < 1)) {
    sendError(res, 400, 'INVALID_MAX_USES', 'maxUses must be a positive integer.');
    return;
  }

  let expiresAt: string | null = null;
  if (typeof body.expiresAt === 'string' && body.expiresAt.trim()) {
    if (!Number.isFinite(Date.parse(body.expiresAt))) {
      sendError(res, 400, 'INVALID_EXPIRES_AT', 'expiresAt must be a valid ISO date string.');
      return;
    }
    expiresAt = body.expiresAt.trim();
  }

  const eventIds = Array.isArray(body.eventIds)
    ? body.eventIds
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0 && !id.includes('/'))
        .map((id) => id.trim())
        .slice(0, 50)
    : [];

  try {
    const db = getAdminDb();
    const couponRef = db.collection('coupons').doc(code);

    const outcome = await db.runTransaction<CouponOutcome>(async (tx) => {
      const existing = await tx.get(couponRef);
      if (existing.exists) {
        return {
          kind: 'error',
          status: 409,
          code: 'COUPON_EXISTS',
          message: `Coupon "${code}" already exists.`,
        };
      }

      const nowIso = new Date().toISOString();
      const couponDoc = {
        code,
        active: body.active !== false,
        discountType,
        discountValue,
        usedCount: 0,
        ...(maxUses !== null ? { maxUses } : {}),
        ...(expiresAt ? { expiresAt } : {}),
        eventIds,
        createdBy: user.uid,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      tx.set(couponRef, {
        ...couponDoc,
        createdAtServer: FieldValue.serverTimestamp(),
        updatedAtServer: FieldValue.serverTimestamp(),
      });

      writeAuditLogInTx(db, tx, {
        action: 'coupon.create',
        actor: user,
        targetType: 'coupon',
        targetId: code,
        summary: `Created coupon "${code}" (${discountType} ${discountValue})`,
        metadata: { discountType, discountValue, active: couponDoc.active },
      });

      return { kind: 'ok', status: 201, coupon: couponDoc };
    });

    if (outcome.kind === 'error') {
      sendError(res, outcome.status, outcome.code, outcome.message);
      return;
    }

    res.status(outcome.status).json({ ok: true, coupon: outcome.coupon });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Coupon admin service is not configured.');
      return;
    }
    sendError(res, 500, 'COUPON_CREATE_FAILED', 'Unable to create coupon right now.');
  }
});

const updateCouponHandler = requireAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }

  const code = normalizeCouponCode(body.code);
  if (!code) {
    sendError(res, 400, 'INVALID_COUPON_CODE', 'A valid coupon code is required.');
    return;
  }

  const patch: Record<string, unknown> = {};
  const changedKeys: string[] = [];

  if (body.active !== undefined) {
    if (typeof body.active !== 'boolean') {
      sendError(res, 400, 'INVALID_ACTIVE', '"active" must be a boolean.');
      return;
    }
    patch.active = body.active;
    changedKeys.push('active');
  }
  if (body.maxUses !== undefined) {
    if (body.maxUses === null || body.maxUses === '') {
      patch.maxUses = FieldValue.delete();
      changedKeys.push('maxUses');
    } else {
      const cap = Math.floor(Number(body.maxUses));
      if (!Number.isFinite(cap) || cap < 1) {
        sendError(res, 400, 'INVALID_MAX_USES', 'maxUses must be a positive integer.');
        return;
      }
      patch.maxUses = cap;
      changedKeys.push('maxUses');
    }
  }
  if (body.expiresAt !== undefined) {
    if (body.expiresAt === null || body.expiresAt === '') {
      patch.expiresAt = FieldValue.delete();
    } else if (typeof body.expiresAt === 'string' && Number.isFinite(Date.parse(body.expiresAt))) {
      patch.expiresAt = body.expiresAt.trim();
    } else {
      sendError(res, 400, 'INVALID_EXPIRES_AT', 'expiresAt must be a valid ISO date string.');
      return;
    }
    changedKeys.push('expiresAt');
  }
  if (body.eventIds !== undefined) {
    if (!Array.isArray(body.eventIds)) {
      sendError(res, 400, 'INVALID_EVENT_IDS', 'eventIds must be an array.');
      return;
    }
    patch.eventIds = body.eventIds
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0 && !id.includes('/'))
      .map((id) => id.trim())
      .slice(0, 50);
    changedKeys.push('eventIds');
  }

  if (changedKeys.length === 0) {
    sendError(res, 400, 'EMPTY_UPDATE', 'No valid fields provided to update.');
    return;
  }

  try {
    const db = getAdminDb();
    const couponRef = db.collection('coupons').doc(code);

    const outcome = await db.runTransaction<CouponOutcome>(async (tx) => {
      const snap = await tx.get(couponRef);
      if (!snap.exists) {
        return { kind: 'error', status: 404, code: 'COUPON_NOT_FOUND', message: 'Coupon not found.' };
      }

      const current = snap.data() as Record<string, unknown>;
      const usedCount = Number(current.usedCount) || 0;
      if (typeof patch.maxUses === 'number' && patch.maxUses < usedCount) {
        return {
          kind: 'error',
          status: 400,
          code: 'INVALID_MAX_USES',
          message: `maxUses cannot be lowered below current usedCount (${usedCount}).`,
        };
      }

      const nowIso = new Date().toISOString();
      tx.update(couponRef, {
        ...patch,
        updatedAt: nowIso,
        updatedAtServer: FieldValue.serverTimestamp(),
      });

      writeAuditLogInTx(db, tx, {
        action: 'coupon.update',
        actor: user,
        targetType: 'coupon',
        targetId: code,
        summary: `Updated coupon "${code}" fields: ${changedKeys.join(', ')}`,
        metadata: {
          changedFields: changedKeys.join(','),
          ...(patch.active !== undefined ? { active: Boolean(patch.active) } : {}),
        },
      });

      return { kind: 'ok', status: 200, coupon: { ...current, ...patch, code, updatedAt: nowIso } };
    });

    if (outcome.kind === 'error') {
      sendError(res, outcome.status, outcome.code, outcome.message);
      return;
    }

    res.status(outcome.status).json({ ok: true, coupon: outcome.coupon });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Coupon admin service is not configured.');
      return;
    }
    sendError(res, 500, 'COUPON_UPDATE_FAILED', 'Unable to update coupon right now.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);

  if (handleCors(req, res, ['GET', 'POST', 'PATCH'])) {
    return;
  }

  if (!requireMethod(req, res, ['GET', 'POST', 'PATCH'])) {
    return;
  }

  if (req.method === 'GET') {
    await listCouponsHandler(req, res);
    return;
  }
  if (req.method === 'POST') {
    await createCouponHandler(req, res);
    return;
  }
  await updateCouponHandler(req, res);
}
