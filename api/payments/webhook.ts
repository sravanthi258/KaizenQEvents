// POST /api/payments/webhook
// Cashfree PG v3 webhook receiver with raw-body HMAC-SHA256 verification, 5-minute replay check,
// transactional `webhookEvents/{dedupeKey}` claiming (stops concurrent duplicate races),
// and cross-check against Cashfree API before settling.

import { createHash } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { FieldValue } from 'firebase-admin/firestore';
import { enqueueAppsScriptSync } from '../_lib/appsScript.js';
import { fetchCashfreeOrder, verifyCashfreeWebhookSignature } from '../_lib/cashfree.js';
import { getCashfreeEnv } from '../_lib/env.js';
import { getAdminDb } from '../_lib/firebaseAdmin.js';
import { applySecurityHeaders, requireMethod, sendError } from '../_lib/http.js';
import {
  markOrderFailedOrExpired,
  markOrderRefunded,
  settlePaidOrder,
} from '../_lib/settlement.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

const MAX_WEBHOOK_BYTES = 1_048_576; // 1 MB hard limit
const CLAIM_LEASE_MS = 60_000; // 60-second processing lease for stale-claim recovery

async function readRawBody(req: VercelRequest): Promise<string> {
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > MAX_WEBHOOK_BYTES) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    return req.body;
  }

  if (Buffer.isBuffer(req.body)) {
    if (req.body.byteLength > MAX_WEBHOOK_BYTES) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    return req.body.toString('utf8');
  }

  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
      totalBytes += buf.byteLength;
      if (totalBytes > MAX_WEBHOOK_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function getHeaderString(req: VercelRequest, name: string): string | undefined {
  const val = req.headers[name.toLowerCase()];
  return Array.isArray(val) ? val[0] : typeof val === 'string' ? val : undefined;
}

interface CashfreeWebhookPayload {
  type?: string;
  event_time?: string;
  data?: {
    order?: {
      order_id?: string;
      order_amount?: number;
      order_status?: string;
    };
    payment?: {
      cf_payment_id?: string | number;
      payment_status?: string;
      payment_amount?: number;
      payment_message?: string;
    };
    refund?: {
      refund_id?: string;
      cf_refund_id?: string | number;
      refund_status?: string;
      order_id?: string;
    };
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);

  if (!requireMethod(req, res, ['POST'])) {
    return;
  }

  let webhookSecret: string;
  try {
    webhookSecret = getCashfreeEnv().webhookSecret;
  } catch {
    sendError(res, 503, 'WEBHOOK_NOT_CONFIGURED', 'Webhook secret is not configured.');
    return;
  }

  let rawBody: string;
  try {
    rawBody = await readRawBody(req);
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Webhook payload exceeds size limit.');
      return;
    }
    sendError(res, 400, 'INVALID_BODY', 'Failed to read webhook body.');
    return;
  }

  const timestampHeader = getHeaderString(req, 'x-webhook-timestamp');
  const signatureHeader = getHeaderString(req, 'x-webhook-signature');

  const sigCheck = verifyCashfreeWebhookSignature(
    rawBody,
    timestampHeader,
    signatureHeader,
    webhookSecret
  );

  if (!sigCheck.valid) {
    sendError(res, 401, 'INVALID_WEBHOOK_SIGNATURE', sigCheck.reason || 'Invalid webhook signature.');
    return;
  }

  let payload: CashfreeWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as CashfreeWebhookPayload;
  } catch {
    sendError(res, 400, 'INVALID_JSON', 'Webhook body is not valid JSON.');
    return;
  }

  const eventType = String(payload.type || '').toUpperCase();
  const orderId = String(payload.data?.order?.order_id || payload.data?.refund?.order_id || '').trim();
  const paymentId = payload.data?.payment?.cf_payment_id
    ? String(payload.data.payment.cf_payment_id)
    : '';
  const refundId =
    payload.data?.refund?.refund_id ||
    (payload.data?.refund?.cf_refund_id ? String(payload.data.refund.cf_refund_id) : '');

  if (!eventType || !orderId) {
    res.status(200).json({ ok: true, ignored: true });
    return;
  }

  const bodyDigest = createHash('sha256').update(rawBody).digest('hex').slice(0, 16);
  const rawDedupeKey = `${eventType}_${orderId}_${paymentId || refundId || bodyDigest}`;
  const dedupeKey = rawDedupeKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);

  let webhookRef: ReturnType<ReturnType<ReturnType<typeof getAdminDb>['collection']>['doc']> | null = null;
  let claimed = false;

  try {
    const db = getAdminDb();
    webhookRef = db.collection('webhookEvents').doc(dedupeKey);

    // Transactional atomic claim stops concurrent duplicate webhooks from double-processing
    const claimState = await db.runTransaction<'claimed' | 'duplicate' | 'in_progress'>(async (tx) => {
      const snap = await tx.get(webhookRef!);
      const nowMs = Date.now();

      if (snap.exists) {
        const existing = snap.data() as Record<string, unknown>;
        if (existing.processed === true) {
          return 'duplicate';
        }
        const claimedAtMs = typeof existing.claimedAtMs === 'number' ? existing.claimedAtMs : 0;
        if (existing.status === 'processing' && nowMs - claimedAtMs < CLAIM_LEASE_MS) {
          return 'in_progress';
        }
      }

      tx.set(
        webhookRef!,
        {
          eventType,
          orderId,
          status: 'processing',
          processed: false,
          claimedAtMs: nowMs,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      return 'claimed';
    });

    if (claimState === 'duplicate') {
      res.status(200).json({ ok: true, duplicate: true, eventType, orderId });
      return;
    }

    if (claimState === 'in_progress') {
      res.status(202).json({ ok: true, inProgress: true, eventType, orderId });
      return;
    }

    claimed = true;

    if (eventType === 'PAYMENT_SUCCESS_WEBHOOK') {
      const cfOrder = await fetchCashfreeOrder(orderId);
      if (String(cfOrder.order_status || '').toUpperCase() !== 'PAID') {
        await webhookRef.set(
          {
            status: 'retryable',
            processed: false,
            deferredStatus: cfOrder.order_status || 'UNKNOWN',
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        res.status(202).json({
          ok: true,
          deferred: true,
          orderId,
          orderStatus: cfOrder.order_status,
        });
        return;
      }

      const verifiedAmount = Number(cfOrder.order_amount);
      const settlement = await settlePaidOrder({
        orderId,
        verifiedAmount,
        paymentId: paymentId || orderId,
        source: 'webhook',
      });

      await webhookRef.set(
        {
          eventType,
          orderId,
          paymentId: paymentId || orderId,
          outcome: settlement.outcome,
          status: 'processed',
          processed: true,
          processedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      if (settlement.outcome === 'amount_mismatch') {
        res.status(200).json({ ok: true, status: 'amount_mismatch', orderId });
        return;
      }

      res.status(200).json({
        ok: true,
        status: settlement.outcome,
        orderId,
        ticketId: settlement.ticketId,
      });
      return;
    }

    if (eventType === 'PAYMENT_FAILED_WEBHOOK' || eventType === 'PAYMENT_USER_DROPPED_WEBHOOK') {
      const reason = String(payload.data?.payment?.payment_message || eventType);
      const result = await markOrderFailedOrExpired(orderId, 'failed', reason);

      await webhookRef.set(
        {
          eventType,
          orderId,
          paymentId: paymentId || null,
          updated: result.updated,
          releasedCoupon: result.releasedCoupon,
          status: 'processed',
          processed: true,
          processedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      res.status(200).json({ ok: true, status: 'failed_recorded', orderId });
      return;
    }

    if (eventType === 'REFUND_STATUS_WEBHOOK') {
      const refundStatus = String(payload.data?.refund?.refund_status || '').toUpperCase();
      if (refundStatus === 'SUCCESS') {
        const result = await markOrderRefunded(orderId, refundId || undefined);
        if (result.updated) {
          const orderSnap = await db.collection('orders').doc(orderId).get();
          const orderData = orderSnap.exists ? (orderSnap.data() as Record<string, unknown>) : null;
          if (orderData) {
            const attendee = (orderData.attendee && typeof orderData.attendee === 'object'
              ? orderData.attendee
              : {}) as Record<string, string>;
            enqueueAppsScriptSync({
              action: 'paymentRefunded',
              eventId: String(orderData.eventId || ''),
              eventTitle: String(orderData.eventTitle || ''),
              fullName: attendee.fullName || '',
              email: attendee.email || '',
              phone: attendee.phone || '',
              year: attendee.year || '',
              college: attendee.college || '',
              branch: attendee.branch || '',
              ticketId: String(orderData.ticketId || ''),
              orderId,
              paymentId: String(orderData.paymentId || ''),
              amount: Number(orderData.expectedAmount) || 0,
              status: 'REFUNDED',
            });
          }
        }
      }

      await webhookRef.set(
        {
          eventType,
          orderId,
          refundId: refundId || null,
          refundStatus,
          status: 'processed',
          processed: true,
          processedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      res.status(200).json({ ok: true, status: 'refund_recorded', orderId });
      return;
    }

    await webhookRef.set(
      {
        eventType,
        orderId,
        ignored: true,
        status: 'processed',
        processed: true,
        processedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    res.status(200).json({ ok: true, ignored: true, eventType, orderId });
  } catch (err) {
    // Release processing claim so Cashfree retries cleanly on transient errors
    if (claimed && webhookRef) {
      await webhookRef
        .set(
          {
            status: 'retryable',
            processed: false,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        )
        .catch(() => {});
    }

    const message = err instanceof Error ? err.message : '';
    if (
      message.includes('Missing required server environment variable') ||
      message.includes('Invalid format for server environment variable')
    ) {
      sendError(res, 503, 'WEBHOOK_NOT_CONFIGURED', 'Webhook backend is not configured.');
      return;
    }
    sendError(res, 503, 'WEBHOOK_PROCESSING_FAILED', 'Temporary error processing webhook.');
  }
}
