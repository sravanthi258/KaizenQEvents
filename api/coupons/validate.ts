// POST /api/coupons/validate
// Authoritative server-side coupon validation against Firestore `events/{eventId}` and `coupons/{CODE}`.
// Never exposes coupon lists, remaining usage quotas, or client-supplied pricing overrides.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAuth } from '../_lib/authMiddleware.js';
import { evaluateCouponDocument, normalizeCouponCode } from '../_lib/coupons.js';
import { getAdminDb } from '../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  readJsonBody,
  requireMethod,
  sendError,
} from '../_lib/http.js';
import { enforceRateLimit, isHoneypotTriggered } from '../_lib/rateLimit.js';
import { attachRequestId, recordMetric } from '../_lib/telemetry.js';

function isValidEventId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return (
    trimmed.length >= 2 &&
    trimmed.length <= 64 &&
    !trimmed.includes('/') &&
    trimmed !== '.' &&
    trimmed !== '..'
  );
}

const validateCouponHandler = requireAuth(async (req, res, user) => {
  if (!enforceRateLimit(req, res, { name: 'coupon_validate', limit: 10, windowMs: 60_000, uid: user.uid })) {
    return;
  }
  const body = readJsonBody<{ eventId?: unknown; couponCode?: unknown }>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }
  if (isHoneypotTriggered(body)) {
    recordMetric('botBlocked');
    sendError(res, 400, 'INVALID_REQUEST', 'Request rejected.');
    return;
  }

  if (!isValidEventId(body.eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'A valid eventId is required.');
    return;
  }

  const eventId = body.eventId.trim();
  const couponCode = normalizeCouponCode(body.couponCode);
  if (!couponCode) {
    sendError(res, 400, 'INVALID_COUPON_CODE', 'Please enter a valid coupon code.');
    return;
  }

  try {
    const db = getAdminDb();
    const [eventSnap, couponSnap] = await Promise.all([
      db.collection('events').doc(eventId).get(),
      db.collection('coupons').doc(couponCode).get(),
    ]);

    if (!eventSnap.exists) {
      sendError(res, 404, 'EVENT_NOT_FOUND', 'Event not found in database.');
      return;
    }

    const eventData = eventSnap.data() as Record<string, unknown>;
    if (eventData.published !== true) {
      sendError(res, 403, 'EVENT_NOT_PUBLISHED', 'This event is not currently published.');
      return;
    }

    if (eventData.isPaid !== true) {
      res.status(200).json({
        ok: true,
        valid: false,
        code: couponCode,
        originalAmount: 0,
        discountAmount: 0,
        finalAmount: 0,
        isFree: true,
        reason: 'Coupons are only applicable to paid events.',
      });
      return;
    }

    const basePrice = Number(eventData.price);
    if (!Number.isFinite(basePrice) || basePrice <= 0) {
      sendError(
        res,
        400,
        'INVALID_EVENT_PRICE',
        'Event pricing configuration is missing or invalid.'
      );
      return;
    }

    const computation = evaluateCouponDocument(
      couponCode,
      couponSnap.exists ? couponSnap.data() : undefined,
      eventId,
      basePrice
    );

    res.status(200).json({
      ok: true,
      ...computation,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (
      message.includes('Missing required server environment variable') ||
      message.includes('Invalid format for server environment variable')
    ) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Coupon validation service is not configured.');
      return;
    }
    sendError(res, 500, 'COUPON_VALIDATION_FAILED', 'Unable to validate coupon right now.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  attachRequestId(req, res);

  if (handleCors(req, res, ['POST'])) {
    return;
  }

  if (!requireMethod(req, res, ['POST'])) {
    return;
  }

  await validateCouponHandler(req, res);
}
