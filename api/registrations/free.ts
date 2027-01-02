// POST /api/registrations/free
// Authoritative server-side free registration & 100%-off coupon redemption.
// Atomically enforces event status, capacity, `{eventId}_{uid}` uniqueness, CSPRNG ticketId,
// and coupon redemption inside a Firestore transaction.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { FieldValue } from 'firebase-admin/firestore';
import { enqueueAppsScriptSync } from '../_lib/appsScript.js';
import { requireAuth } from '../_lib/authMiddleware.js';
import { evaluateCouponDocument, normalizeCouponCode } from '../_lib/coupons.js';
import { getAdminDb } from '../_lib/firebaseAdmin.js';
import { sendInAppNotification } from '../_lib/notifications.js';
import {
  applySecurityHeaders,
  handleCors,
  readJsonBody,
  requireMethod,
  sendError,
} from '../_lib/http.js';
import { generateServerTicketId } from '../_lib/ids.js';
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

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

type TxOutcome =
  | { kind: 'ok'; registrationId: string; ticketId: string; eventTitle: string; couponCode: string }
  | { kind: 'error'; status: number; code: string; message: string };

const freeRegistrationHandler = requireAuth(async (req, res, user) => {
  if (!enforceRateLimit(req, res, { name: 'reg_free', limit: 10, windowMs: 60_000, uid: user.uid })) {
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

    const outcome = await db.runTransaction<TxOutcome>(async (tx) => {
      // All reads before writes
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

      let appliedCoupon = '';
      if (eventData.isPaid === true) {
        const basePrice = Number(eventData.price);
        if (!Number.isFinite(basePrice) || basePrice <= 0) {
          return {
            kind: 'error',
            status: 400,
            code: 'INVALID_EVENT_PRICE',
            message: 'Event pricing configuration is missing or invalid.',
          };
        }

        if (!couponCode) {
          return {
            kind: 'error',
            status: 400,
            code: 'PAYMENT_REQUIRED',
            message: 'This is a paid event. Complete payment or apply a valid 100%-off coupon.',
          };
        }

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

        if (!evalResult.isFree) {
          return {
            kind: 'error',
            status: 400,
            code: 'COUPON_NOT_FREE',
            message: 'This coupon gives a partial discount. Please complete payment to register.',
          };
        }

        appliedCoupon = couponCode;
        if (couponRef) {
          tx.update(couponRef, {
            usedCount: FieldValue.increment(1),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }

      const ticketId = generateServerTicketId();
      const eventTitle = String(eventData.title || eventId);
      const nowIso = new Date().toISOString();

      tx.set(regRef, {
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
        amountPaid: 0,
        paymentStatus: 'free',
        status: 'confirmed',
        ticketId,
        timestamp: nowIso,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.update(eventRef, {
        currentAttendees: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp(),
      });

      return {
        kind: 'ok',
        registrationId,
        ticketId,
        eventTitle,
        couponCode: appliedCoupon,
      };
    });

    if (outcome.kind === 'error') {
      sendError(res, outcome.status, outcome.code, outcome.message);
      return;
    }

    // Non-blocking bounded queue with retry & backpressure
    enqueueAppsScriptSync({
      action: 'registrationConfirmed',
      eventId,
      eventTitle: outcome.eventTitle,
      fullName,
      email,
      phone,
      year,
      college,
      branch,
      ticketId: outcome.ticketId,
      amount: 0,
      status: outcome.couponCode ? 'REGISTERED (100% OFF VIA COUPON)' : 'REGISTERED (FREE)',
      couponCode: outcome.couponCode,
    });

    // Best-effort Stage 4 in-app notification
    void sendInAppNotification(db, {
      uid: user.uid,
      title: `Registered: ${outcome.eventTitle}`,
      message: `Your registration is confirmed. Event pass ID: ${outcome.ticketId}.`,
      category: 'registration',
      link: `/pass/${outcome.ticketId}`,
    });

    res.status(201).json({
      ok: true,
      registrationId: outcome.registrationId,
      ticketId: outcome.ticketId,
      eventId,
      eventTitle: outcome.eventTitle,
      status: 'confirmed',
      paymentStatus: 'free',
      amountPaid: 0,
      couponCode: outcome.couponCode,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (
      message.includes('Missing required server environment variable') ||
      message.includes('Invalid format for server environment variable')
    ) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Registration service is not configured.');
      return;
    }
    sendError(res, 500, 'REGISTRATION_FAILED', 'Unable to complete registration right now.');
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

  await freeRegistrationHandler(req, res);
}
