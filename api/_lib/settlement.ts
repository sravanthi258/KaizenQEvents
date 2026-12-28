// Idempotent Firestore settlement transactions shared by `/api/payments/verify` and `/api/payments/webhook`.
// Guarantees zero duplicate registrations, zero underpaid confirmations, and clean refund/failure transitions.

import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from './firebaseAdmin.js';
import { generateServerTicketId } from './ids.js';
import { enqueueAppsScriptSync, type SignedSyncPayload } from './appsScript.js';

export interface SettlementResult {
  outcome: 'settled' | 'already_settled' | 'amount_mismatch' | 'not_found';
  ticketId?: string;
  registrationId?: string;
  orderId: string;
  amountPaid?: number;
}

/**
 * Atomically settles a verified PAID Cashfree order inside a Firestore transaction.
 */
export async function settlePaidOrder(params: {
  orderId: string;
  verifiedAmount: number;
  paymentId: string;
  source: 'verify_api' | 'webhook';
}): Promise<SettlementResult> {
  const db = getAdminDb();
  const orderRef = db.collection('orders').doc(params.orderId);

  let syncInfo: SignedSyncPayload | null = null;

  const result = await db.runTransaction<SettlementResult>(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) {
      return { outcome: 'not_found', orderId: params.orderId };
    }

    const order = orderSnap.data() as Record<string, unknown>;
    const expectedAmount = Number(order.expectedAmount);
    const uid = String(order.uid || '');
    const eventId = String(order.eventId || '');
    const registrationId = `${eventId}_${uid}`;
    const regRef = db.collection('registrations').doc(registrationId);

    // Idempotency: if already settled, return existing ticketId with zero duplicate writes/emails
    if (order.status === 'paid') {
      return {
        outcome: 'already_settled',
        orderId: params.orderId,
        registrationId,
        ticketId: typeof order.ticketId === 'string' ? order.ticketId : undefined,
        amountPaid: expectedAmount,
      };
    }

    // Strict server-side amount verification (never settle an underpaid/tampered order)
    if (!Number.isFinite(expectedAmount) || Math.abs(params.verifiedAmount - expectedAmount) > 0.009) {
      tx.update(orderRef, {
        status: 'amount_mismatch',
        mismatchAmount: params.verifiedAmount,
        mismatchPaymentId: params.paymentId,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return { outcome: 'amount_mismatch', orderId: params.orderId };
    }

    const regSnap = await tx.get(regRef);
    const eventRef = db.collection('events').doc(eventId);
    const eventSnap = await tx.get(eventRef);
    const existingReg = regSnap.exists ? (regSnap.data() as Record<string, unknown>) : null;
    const ticketId =
      existingReg && typeof existingReg.ticketId === 'string' && existingReg.ticketId
        ? existingReg.ticketId
        : generateServerTicketId();

    const attendee = (order.attendee && typeof order.attendee === 'object'
      ? order.attendee
      : {}) as Record<string, string>;

    const eventTitle = String(order.eventTitle || '');
    const couponCode = typeof order.couponCode === 'string' ? order.couponCode : '';
    const nowIso = new Date().toISOString();

    tx.update(orderRef, {
      status: 'paid',
      paymentId: params.paymentId,
      ticketId,
      settledVia: params.source,
      paidAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.set(
      regRef,
      {
        uid,
        eventId,
        eventTitle,
        fullName: attendee.fullName || '',
        email: (attendee.email || '').toLowerCase(),
        phone: attendee.phone || '',
        year: attendee.year || '',
        college: attendee.college || '',
        branch: attendee.branch || '',
        registrationType: 'solo',
        couponCode,
        orderId: params.orderId,
        paymentId: params.paymentId,
        amountPaid: expectedAmount,
        paymentStatus: 'paid',
        status: 'confirmed',
        ticketId,
        timestamp: existingReg && typeof existingReg.timestamp === 'string' ? existingReg.timestamp : nowIso,
        updatedAt: FieldValue.serverTimestamp(),
        ...(existingReg ? {} : { createdAt: FieldValue.serverTimestamp() }),
      },
      { merge: true }
    );

    if (eventSnap.exists) {
      tx.update(eventRef, {
        currentAttendees: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    syncInfo = {
      action: 'registrationConfirmed',
      eventId,
      eventTitle,
      fullName: attendee.fullName || 'Participant',
      email: (attendee.email || '').toLowerCase(),
      phone: attendee.phone || '',
      year: attendee.year || '',
      college: attendee.college || '',
      branch: attendee.branch || '',
      ticketId,
      orderId: params.orderId,
      paymentId: params.paymentId,
      amount: expectedAmount,
      status: 'PAID',
      couponCode,
    };

    return {
      outcome: 'settled',
      orderId: params.orderId,
      registrationId,
      ticketId,
      amountPaid: expectedAmount,
    };
  });

  if (result.outcome === 'settled' && syncInfo) {
    // Non-blocking bounded queue with retry & backpressure (Firestore already committed)
    enqueueAppsScriptSync(syncInfo);
  }

  return result;
}

/**
 * Marks a pending order as `failed` or `expired` and atomically releases any reserved coupon slot.
 */
export async function markOrderFailedOrExpired(
  orderId: string,
  nextStatus: 'failed' | 'expired',
  reason?: string
): Promise<{ updated: boolean; releasedCoupon: boolean }> {
  const db = getAdminDb();
  const orderRef = db.collection('orders').doc(orderId);

  return db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) {
      return { updated: false, releasedCoupon: false };
    }

    const order = orderSnap.data() as Record<string, unknown>;
    // Never downgrade an already paid or refunded order
    if (order.status === 'paid' || order.status === 'refunded') {
      return { updated: false, releasedCoupon: false };
    }

    // Execute all Firestore transaction reads before any writes
    let releasedCoupon = false;
    const couponCode = typeof order.couponCode === 'string' ? order.couponCode : '';
    const couponRef =
      order.couponReserved === true && couponCode
        ? db.collection('coupons').doc(couponCode)
        : null;
    const couponSnap = couponRef ? await tx.get(couponRef) : null;

    const uid = String(order.uid || '');
    const eventId = String(order.eventId || '');
    const regRef = uid && eventId ? db.collection('registrations').doc(`${eventId}_${uid}`) : null;
    const regSnap = regRef ? await tx.get(regRef) : null;

    // Writes
    if (couponRef && couponSnap?.exists) {
      const used = Number((couponSnap.data() as Record<string, unknown>).usedCount) || 0;
      tx.update(couponRef, {
        usedCount: Math.max(0, used - 1),
        updatedAt: FieldValue.serverTimestamp(),
      });
      releasedCoupon = true;
    }

    tx.update(orderRef, {
      status: nextStatus,
      couponReserved: false,
      failureReason: reason || null,
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (regRef && regSnap?.exists && (regSnap.data() as Record<string, unknown>).paymentStatus === 'pending') {
      tx.update(regRef, {
        paymentStatus: 'failed',
        status: 'cancelled',
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    return { updated: true, releasedCoupon };
  });
}

/**
 * Atomically marks a paid order as `refunded` and cancels the associated registration.
 */
export async function markOrderRefunded(
  orderId: string,
  refundId?: string
): Promise<{ updated: boolean }> {
  const db = getAdminDb();
  const orderRef = db.collection('orders').doc(orderId);

  return db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) {
      return { updated: false };
    }

    const order = orderSnap.data() as Record<string, unknown>;
    if (order.status === 'refunded') {
      return { updated: false };
    }

    // Execute all Firestore transaction reads before any writes
    const uid = String(order.uid || '');
    const eventId = String(order.eventId || '');
    const regRef = uid && eventId ? db.collection('registrations').doc(`${eventId}_${uid}`) : null;
    const eventRef = uid && eventId && order.status === 'paid' ? db.collection('events').doc(eventId) : null;

    const regSnap = regRef ? await tx.get(regRef) : null;
    const eventSnap = eventRef ? await tx.get(eventRef) : null;

    // Writes
    tx.update(orderRef, {
      status: 'refunded',
      refundId: refundId || null,
      refundedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (regRef && regSnap?.exists) {
      tx.update(regRef, {
        paymentStatus: 'refunded',
        status: 'cancelled',
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    if (eventRef && eventSnap?.exists) {
      const count = Number((eventSnap.data() as Record<string, unknown>).currentAttendees) || 0;
      tx.update(eventRef, {
        currentAttendees: Math.max(0, count - 1),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    return { updated: true };
  });
}
