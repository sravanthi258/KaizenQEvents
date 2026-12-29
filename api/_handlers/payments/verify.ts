// POST /api/payments/verify
// Verifies a Cashfree order server-side against Cashfree PG v3 (never trusts frontend status/amount),
// checks caller ownership (`order.uid === user.uid` or admin), and settles atomically/idempotently.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAuth } from '../../_lib/authMiddleware.js';
import { fetchCashfreeOrder, fetchCashfreePayments } from '../../_lib/cashfree.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  readJsonBody,
  requireMethod,
  sendError,
} from '../../_lib/http.js';
import { markOrderFailedOrExpired, settlePaidOrder } from '../../_lib/settlement.js';

const ORDER_ID_REGEX = /^kqe_ord_[a-f0-9]{16}$/;

const verifyPaymentHandler = requireAuth(async (req, res, user) => {
  const body = readJsonBody<{ orderId?: unknown }>(req);
  if (!body || typeof body.orderId !== 'string') {
    sendError(res, 400, 'INVALID_ORDER_ID', 'A valid orderId is required.');
    return;
  }

  const orderId = body.orderId.trim();
  if (!ORDER_ID_REGEX.test(orderId)) {
    sendError(res, 400, 'INVALID_ORDER_ID', 'Invalid orderId format.');
    return;
  }

  try {
    const db = getAdminDb();
    const orderSnap = await db.collection('orders').doc(orderId).get();
    if (!orderSnap.exists) {
      sendError(res, 404, 'ORDER_NOT_FOUND', 'Order not found.');
      return;
    }

    const order = orderSnap.data() as Record<string, unknown>;
    if (order.uid !== user.uid && !user.isAdmin) {
      sendError(res, 403, 'ORDER_FORBIDDEN', 'You do not have permission to verify this order.');
      return;
    }

    // Fast idempotent path if webhook already settled this order
    if (order.status === 'paid') {
      res.status(200).json({
        ok: true,
        status: 'paid',
        alreadySettled: true,
        orderId,
        ticketId: typeof order.ticketId === 'string' ? order.ticketId : undefined,
        paymentId: typeof order.paymentId === 'string' ? order.paymentId : undefined,
        amountPaid: Number(order.expectedAmount),
      });
      return;
    }

    if (order.status === 'refunded') {
      res.status(200).json({
        ok: true,
        status: 'refunded',
        orderId,
        message: 'This order has been refunded.',
      });
      return;
    }

    const cfOrder = await fetchCashfreeOrder(orderId);
    const cfStatus = String(cfOrder.order_status || '').toUpperCase();

    if (cfStatus === 'PAID') {
      const payments = await fetchCashfreePayments(orderId);
      const successTxn =
        payments.find((p) => String(p.payment_status || '').toUpperCase() === 'SUCCESS') ||
        payments[0];
      const paymentId =
        successTxn && successTxn.cf_payment_id ? String(successTxn.cf_payment_id) : orderId;
      const verifiedAmount = Number(cfOrder.order_amount);

      const settlement = await settlePaidOrder({
        orderId,
        verifiedAmount,
        paymentId,
        source: 'verify_api',
      });

      if (settlement.outcome === 'amount_mismatch') {
        sendError(
          res,
          409,
          'PAYMENT_AMOUNT_MISMATCH',
          'Verified payment amount does not match the expected order amount.'
        );
        return;
      }

      if (settlement.outcome === 'not_found') {
        sendError(res, 404, 'ORDER_NOT_FOUND', 'Order not found.');
        return;
      }

      res.status(200).json({
        ok: true,
        status: 'paid',
        alreadySettled: settlement.outcome === 'already_settled',
        orderId,
        ticketId: settlement.ticketId,
        paymentId,
        amountPaid: settlement.amountPaid,
      });
      return;
    }

    if (cfStatus === 'EXPIRED' || cfStatus === 'TERMINATED' || cfStatus === 'FAILED') {
      await markOrderFailedOrExpired(
        orderId,
        cfStatus === 'EXPIRED' ? 'expired' : 'failed',
        `CASHFREE_${cfStatus}`
      );
      res.status(402).json({
        ok: false,
        status: cfStatus.toLowerCase(),
        orderId,
        error: {
          code: 'PAYMENT_NOT_COMPLETED',
          message: `Payment was not completed (status: ${cfStatus}).`,
        },
      });
      return;
    }

    // ACTIVE or bank-processing status — retryable 202
    res.status(202).json({
      ok: true,
      status: 'pending',
      orderId,
      message: 'Payment is still being confirmed. Please retry in a few seconds.',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (
      message.includes('Missing required server environment variable') ||
      message.includes('Invalid format for server environment variable') ||
      message.includes('Invalid server environment variable')
    ) {
      sendError(res, 503, 'PAYMENT_NOT_CONFIGURED', 'Payment verification service is not configured.');
      return;
    }
    sendError(res, 502, 'PAYMENT_VERIFY_FAILED', 'Unable to verify payment status right now.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);

  if (handleCors(req, res, ['POST'])) {
    return;
  }

  if (!requireMethod(req, res, ['POST'])) {
    return;
  }

  await verifyPaymentHandler(req, res);
}
