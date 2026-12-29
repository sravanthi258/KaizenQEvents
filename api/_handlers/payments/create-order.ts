// POST /api/payments/create-order
// Creates a Cashfree PG v3 order using strictly server-derived pricing from Firestore.
// Never trusts client-supplied `amount`, `price`, or `discount`. Atomically reserves coupons
// and releases them immediately if Cashfree order creation fails.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { FieldValue } from 'firebase-admin/firestore';
import { requireAuth } from '../../_lib/authMiddleware.js';
import { createCashfreeOrder, resolveSafeReturnUrl } from '../../_lib/cashfree.js';
import { evaluateCouponDocument, normalizeCouponCode } from '../../_lib/coupons.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  readJsonBody,
  requireMethod,
  sendError,
} from '../../_lib/http.js';
import { generateServerOrderId } from '../../_lib/ids.js';
import { enforceRateLimit, isHoneypotTriggered } from '../../_lib/rateLimit.js';
import { markOrderFailedOrExpired } from '../../_lib/settlement.js';
import { attachRequestId, recordMetric } from '../../_lib/telemetry.js';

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

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

type ReserveOutcome =
  | {
      kind: 'reserved';
      orderId: string;
      eventTitle: string;
      originalAmount: number;
      discountAmount: number;
      finalAmount: number;
      couponCode: string;
    }
  | { kind: 'free'; eventTitle: string; originalAmount: number; discountAmount: number; couponCode: string }
  | { kind: 'error'; status: number; code: string; message: string };

const createOrderHandler = requireAuth(async (req, res, user) => {
  if (!enforceRateLimit(req, res, { name: 'create_order', limit: 8, windowMs: 60_000, uid: user.uid })) {
    return;
  }
  const body = readJsonBody<Record<string, unknown>>(req);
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
  const fullName = cleanText(body.fullName, 120);
  const email = (cleanText(body.email, 160) || user.email || '').toLowerCase();
  const phone = cleanText(body.phone, 24);
  const year = cleanText(body.year, 60);
  const college = cleanText(body.college, 160);
  const branch = cleanText(body.branch, 100);
  const couponCode = normalizeCouponCode(body.couponCode);

  if (!fullName || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    sendError(res, 400, 'INVALID_ATTENDEE', 'A valid full name and email address are required.');
    return;
  }

  if (!phone || phone.replace(/\D/g, '').length < 10) {
    sendError(res, 400, 'INVALID_PHONE', 'A valid 10-digit WhatsApp/phone number is required.');
    return;
  }

  try {
    const db = getAdminDb();
    const registrationId = `${eventId}_${user.uid}`;
    const eventRef = db.collection('events').doc(eventId);
    const regRef = db.collection('registrations').doc(registrationId);
    const couponRef = couponCode ? db.collection('coupons').doc(couponCode) : null;
    const orderId = generateServerOrderId();
    const orderRef = db.collection('orders').doc(orderId);

    const reserved = await db.runTransaction<ReserveOutcome>(async (tx) => {
      // Execute all reads before writes
      const [eventSnap, regSnap, couponSnap] = await Promise.all([
        tx.get(eventRef),
        tx.get(regRef),
        couponRef ? tx.get(couponRef) : Promise.resolve(null),
      ]);

      if (!eventSnap.exists) {
        return {
          kind: 'error',
          status: 404,
          code: 'EVENT_NOT_FOUND',
          message: 'Event not found in database.',
        };
      }

      const eventData = eventSnap.data() as Record<string, unknown>;
      if (eventData.published !== true) {
        return {
          kind: 'error',
          status: 403,
          code: 'EVENT_NOT_PUBLISHED',
          message: 'This event is not currently accepting registrations.',
        };
      }

      if (eventData.status !== 'Open') {
        return {
          kind: 'error',
          status: 409,
          code: 'EVENT_CLOSED',
          message: 'Registrations for this event are closed.',
        };
      }

      if (regSnap.exists && (regSnap.data() as Record<string, unknown>).status === 'confirmed') {
        return {
          kind: 'error',
          status: 409,
          code: 'ALREADY_REGISTERED',
          message: 'You are already registered for this event.',
        };
      }

      const maxAttendees =
        typeof eventData.maxAttendees === 'number' && eventData.maxAttendees > 0
          ? eventData.maxAttendees
          : null;
      const currentAttendees = Number(eventData.currentAttendees) || 0;
      if (maxAttendees !== null && currentAttendees >= maxAttendees) {
        return {
          kind: 'error',
          status: 409,
          code: 'EVENT_FULL',
          message: 'This event has reached maximum capacity.',
        };
      }

      if (eventData.isPaid !== true) {
        return {
          kind: 'free',
          eventTitle: String(eventData.title || eventId),
          originalAmount: 0,
          discountAmount: 0,
          couponCode: '',
        };
      }

      // Strictly read authoritative price from Firestore — never fall back to client payload or hardcoded values
      const basePrice = Number(eventData.price);
      if (!Number.isFinite(basePrice) || basePrice <= 0) {
        return {
          kind: 'error',
          status: 400,
          code: 'INVALID_EVENT_PRICE',
          message: 'Payment configuration error: event price is missing or invalid.',
        };
      }

      const eventTitle = String(eventData.title || eventId);
      let originalAmount = basePrice;
      let discountAmount = 0;
      let finalAmount = basePrice;
      let appliedCoupon = '';
      let couponReserved = false;

      if (couponCode) {
        const evalResult = evaluateCouponDocument(
          couponCode,
          couponSnap?.exists ? couponSnap.data() : undefined,
          eventId,
          basePrice
        );
        if (!evalResult.valid) {
          return {
            kind: 'error',
            status: 400,
            code: 'INVALID_COUPON',
            message: evalResult.reason || 'Invalid coupon code.',
          };
        }

        originalAmount = evalResult.originalAmount;
        discountAmount = evalResult.discountAmount;
        finalAmount = evalResult.finalAmount;
        appliedCoupon = couponCode;

        if (evalResult.isFree) {
          return {
            kind: 'free',
            eventTitle,
            originalAmount,
            discountAmount,
            couponCode: appliedCoupon,
          };
        }

        if (couponRef) {
          tx.update(couponRef, {
            usedCount: FieldValue.increment(1),
            updatedAt: FieldValue.serverTimestamp(),
          });
          couponReserved = true;
        }
      }

      tx.set(orderRef, {
        orderId,
        uid: user.uid,
        eventId,
        eventTitle,
        originalAmount,
        discountAmount,
        expectedAmount: finalAmount,
        currency: 'INR',
        couponCode: appliedCoupon,
        couponReserved,
        status: 'pending',
        attendee: {
          fullName,
          email,
          phone,
          year,
          college,
          branch,
        },
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(
        regRef,
        {
          uid: user.uid,
          eventId,
          eventTitle,
          fullName,
          email,
          phone,
          year,
          college,
          branch,
          registrationType: 'solo',
          couponCode: appliedCoupon,
          orderId,
          amountPaid: 0,
          paymentStatus: 'pending',
          status: 'pending',
          updatedAt: FieldValue.serverTimestamp(),
          ...(regSnap.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
        },
        { merge: true }
      );

      return {
        kind: 'reserved',
        orderId,
        eventTitle,
        originalAmount,
        discountAmount,
        finalAmount,
        couponCode: appliedCoupon,
      };
    });

    if (reserved.kind === 'error') {
      sendError(res, reserved.status, reserved.code, reserved.message);
      return;
    }

    if (reserved.kind === 'free') {
      res.status(200).json({
        ok: true,
        requiresPayment: false,
        finalAmount: 0,
        originalAmount: reserved.originalAmount,
        discountAmount: reserved.discountAmount,
        couponCode: reserved.couponCode,
      });
      return;
    }

    const safeReturnUrl = resolveSafeReturnUrl(
      body.returnUrl,
      `/events/${encodeURIComponent(eventId)}/register`
    );

    let cfOrder;
    try {
      cfOrder = await createCashfreeOrder({
        orderId: reserved.orderId,
        amount: reserved.finalAmount,
        customerId: user.uid,
        customerName: fullName,
        customerEmail: email,
        customerPhone: phone,
        returnUrl: safeReturnUrl,
        orderNote: `Registration for ${reserved.eventTitle}`,
      });
    } catch (cfErr) {
      const reason = cfErr instanceof Error ? cfErr.message : 'Cashfree order creation failed.';
      // Immediately release any reserved coupon and mark pending order failed
      await markOrderFailedOrExpired(reserved.orderId, 'failed', reason).catch(() => {});

      if (reason.includes('Missing required server environment variable') || reason.includes('Invalid server environment variable')) {
        sendError(res, 503, 'PAYMENT_NOT_CONFIGURED', 'Payment gateway is not configured.');
        return;
      }
      sendError(res, 502, 'PAYMENT_GATEWAY_ERROR', reason);
      return;
    }

    await orderRef
      .set(
        {
          paymentSessionId: cfOrder.payment_session_id,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      )
      .catch(() => {});

    res.status(200).json({
      ok: true,
      requiresPayment: true,
      orderId: cfOrder.order_id,
      paymentSessionId: cfOrder.payment_session_id,
      amount: reserved.finalAmount,
      originalAmount: reserved.originalAmount,
      discountAmount: reserved.discountAmount,
      couponCode: reserved.couponCode,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (
      message.includes('Missing required server environment variable') ||
      message.includes('Invalid format for server environment variable')
    ) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Payment service is not configured.');
      return;
    }
    sendError(res, 500, 'ORDER_CREATION_FAILED', 'Unable to initiate payment right now.');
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

  await createOrderHandler(req, res);
}
