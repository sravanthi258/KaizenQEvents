// POST /api/cron/cleanup-pending-orders
// Safe abandoned-order TTL cleanup that releases reserved coupon slots ONLY after
// verifying with Cashfree that the order is not PAID.
// Protected by `Authorization: Bearer <CRON_SECRET>` using constant-time comparison.

import { timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { fetchCashfreeOrder, fetchCashfreePayments } from '../../_lib/cashfree.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import { applySecurityHeaders, requireMethod, sendError } from '../../_lib/http.js';
import { markOrderFailedOrExpired, settlePaidOrder } from '../../_lib/settlement.js';
import { toMillis } from '../../_lib/validation.js';

const DEFAULT_TTL_MINUTES = 30;
const MIN_TTL_MINUTES = 15;
const MAX_BATCH = 50;

function verifyCronSecret(authHeader: string | undefined, expectedSecret: string): boolean {
  if (!authHeader || !expectedSecret) return false;
  const match = authHeader.match(/^Bearer\s+([^\s]+)$/i);
  if (!match || !match[1]) return false;
  const a = Buffer.from(match[1], 'utf8');
  const b = Buffer.from(expectedSecret, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);

  if (!requireMethod(req, res, ['POST'])) {
    return;
  }

  const cronSecret = (process.env.CRON_SECRET || '').trim();
  if (!cronSecret) {
    sendError(res, 503, 'CRON_NOT_CONFIGURED', 'CRON_SECRET is not configured.');
    return;
  }

  const rawAuth = req.headers.authorization;
  const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
  if (!verifyCronSecret(authHeader, cronSecret)) {
    sendError(res, 401, 'CRON_UNAUTHORIZED', 'Invalid cron authorization token.');
    return;
  }

  const rawTtl = Number(process.env.PENDING_ORDER_TTL_MINUTES);
  const ttlMinutes = Number.isFinite(rawTtl) && rawTtl >= MIN_TTL_MINUTES ? rawTtl : DEFAULT_TTL_MINUTES;
  const cutoffMs = Date.now() - ttlMinutes * 60 * 1000;

  try {
    const db = getAdminDb();
    const snap = await db
      .collection('orders')
      .where('status', '==', 'pending')
      .where('couponReserved', '==', true)
      .limit(MAX_BATCH)
      .get();

    let scanned = 0;
    let expired = 0;
    let releasedCoupons = 0;
    let settledPaid = 0;
    let skipped = 0;

    for (const docSnap of snap.docs) {
      scanned++;
      const orderId = docSnap.id;
      const data = docSnap.data() as Record<string, unknown>;
      const createdMs = toMillis(data.createdAt) ?? toMillis(data.updatedAt);

      if (createdMs === null || createdMs > cutoffMs) {
        skipped++;
        continue;
      }

      // Always verify against Cashfree before expiring so a real paid order is never dropped
      let cfStatus = '';
      let cfAmount = 0;
      try {
        const cfOrder = await fetchCashfreeOrder(orderId);
        cfStatus = String(cfOrder.order_status || '').toUpperCase();
        cfAmount = Number(cfOrder.order_amount);
      } catch {
        // Leave pending if Cashfree is temporarily unreachable
        skipped++;
        continue;
      }

      if (cfStatus === 'PAID') {
        const payments = await fetchCashfreePayments(orderId);
        const paidTxn =
          payments.find((p) => String(p.payment_status || '').toUpperCase() === 'SUCCESS') ||
          payments[0];
        const paymentId = paidTxn?.cf_payment_id ? String(paidTxn.cf_payment_id) : orderId;
        const settled = await settlePaidOrder({
          orderId,
          verifiedAmount: cfAmount,
          paymentId,
          source: 'verify_api',
        });
        if (settled.outcome === 'settled') settledPaid++;
        continue;
      }

      if (cfStatus === 'ACTIVE') {
        // Still active at Cashfree — leave untouched until expired/terminated
        skipped++;
        continue;
      }

      const result = await markOrderFailedOrExpired(orderId, 'expired', `TTL_EXPIRED_${cfStatus || 'UNKNOWN'}`);
      if (result.updated) expired++;
      if (result.releasedCoupon) releasedCoupons++;
    }

    res.status(200).json({
      ok: true,
      ttlMinutes,
      scanned,
      expired,
      releasedCoupons,
      settledPaid,
      skipped,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Cleanup service is not configured.');
      return;
    }
    sendError(res, 500, 'CLEANUP_FAILED', 'Unable to run pending-order cleanup right now.');
  }
}
