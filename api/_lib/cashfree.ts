// Server-side Cashfree PG v3 client & HMAC-SHA256 webhook signature verification.
// Never import this module from frontend code under `src/`.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { getAllowedOrigins, getCashfreeEnv } from './env.js';
import { withRetry } from './retry.js';

const CASHFREE_API_VERSION = '2023-08-01';
const MAX_WEBHOOK_SKEW_MS = 5 * 60 * 1000; // 5-minute replay protection window

export interface CashfreeOrderInput {
  orderId: string;
  amount: number;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  returnUrl: string;
  orderNote: string;
}

export interface CashfreeOrderResult {
  order_id: string;
  order_status: string;
  order_amount: number;
  order_currency?: string;
  payment_session_id?: string;
  message?: string;
}

export interface CashfreePaymentItem {
  cf_payment_id?: string | number;
  payment_status?: string;
  payment_amount?: number;
}

function getBaseUrl(): string {
  const { env } = getCashfreeEnv();
  return env === 'production'
    ? 'https://api.cashfree.com/pg'
    : 'https://sandbox.cashfree.com/pg';
}

function getCashfreeHeaders(): Record<string, string> {
  const { appId, secretKey } = getCashfreeEnv();
  return {
    'x-client-id': appId,
    'x-client-secret': secretKey,
    'x-api-version': CASHFREE_API_VERSION,
    'Content-Type': 'application/json',
  };
}

/**
 * Restricts payment return URLs strictly to allowlisted origins (prevents open redirects).
 */
export function resolveSafeReturnUrl(candidate: unknown, fallbackPath: string): string {
  const allowedOrigins = getAllowedOrigins();
  const primaryOrigin = allowedOrigins[0] || 'https://kaizenqevents.click';
  const fallback = `${primaryOrigin}${fallbackPath.startsWith('/') ? fallbackPath : `/${fallbackPath}`}`;

  if (typeof candidate !== 'string' || !candidate.trim()) {
    return fallback;
  }

  try {
    const parsed = new URL(candidate.trim());
    if (allowedOrigins.includes(parsed.origin) && (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return parsed.toString();
    }
  } catch {
    return fallback;
  }

  return fallback;
}

export async function createCashfreeOrder(
  input: CashfreeOrderInput
): Promise<CashfreeOrderResult> {
  const cleanPhone = input.customerPhone.replace(/\D/g, '').slice(-10);
  const safePhone = cleanPhone.length === 10 ? cleanPhone : '9999999999';
  const safeCustomerId = input.customerId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50) || 'cust_kqe';

  const body = {
    order_id: input.orderId,
    order_amount: input.amount,
    order_currency: 'INR',
    customer_details: {
      customer_id: safeCustomerId,
      customer_name: input.customerName.slice(0, 100) || 'Participant',
      customer_email: input.customerEmail,
      customer_phone: safePhone,
    },
    order_meta: {
      return_url: input.returnUrl,
    },
    order_note: input.orderNote.slice(0, 200),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(`${getBaseUrl()}/orders`, {
      method: 'POST',
      headers: getCashfreeHeaders(),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = (await response.json()) as CashfreeOrderResult;
    if (!response.ok || !data.payment_session_id) {
      throw new Error(data.message || `Cashfree order creation failed (HTTP ${response.status}).`);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchCashfreeOrder(orderId: string): Promise<CashfreeOrderResult> {
  return withRetry(
    async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch(
          `${getBaseUrl()}/orders/${encodeURIComponent(orderId)}`,
          {
            method: 'GET',
            headers: getCashfreeHeaders(),
            signal: controller.signal,
          }
        );
        const data = (await response.json()) as CashfreeOrderResult;
        if (!response.ok) {
          const err = new Error(
            data.message || `Cashfree order lookup failed (HTTP ${response.status}).`
          ) as Error & { status: number };
          err.status = response.status;
          throw err;
        }
        return data;
      } finally {
        clearTimeout(timer);
      }
    },
    { maxRetries: 2, baseDelayMs: 150, maxDelayMs: 1000 }
  );
}

export async function fetchCashfreePayments(orderId: string): Promise<CashfreePaymentItem[]> {
  try {
    return await withRetry(
      async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        try {
          const response = await fetch(
            `${getBaseUrl()}/orders/${encodeURIComponent(orderId)}/payments`,
            {
              method: 'GET',
              headers: getCashfreeHeaders(),
              signal: controller.signal,
            }
          );
          if (!response.ok) {
            const err = new Error(`Cashfree payments HTTP ${response.status}`) as Error & {
              status: number;
            };
            err.status = response.status;
            throw err;
          }
          const data = (await response.json()) as unknown;
          return Array.isArray(data) ? (data as CashfreePaymentItem[]) : [];
        } finally {
          clearTimeout(timer);
        }
      },
      { maxRetries: 2, baseDelayMs: 150, maxDelayMs: 1000 }
    );
  } catch {
    return [];
  }
}

/**
 * Verifies Cashfree webhook authenticity using HMAC-SHA256 + constant-time comparison
 * and enforces a 5-minute timestamp skew limit to prevent replay attacks.
 *
 * Cashfree spec: base64(HMAC_SHA256(webhookSecret, timestamp + rawBody))
 */
export function verifyCashfreeWebhookSignature(
  rawBody: string,
  timestampHeader: string | undefined,
  signatureHeader: string | undefined,
  webhookSecret: string,
  nowMs = Date.now()
): { valid: boolean; reason?: string } {
  if (!timestampHeader || !signatureHeader || !webhookSecret) {
    return { valid: false, reason: 'Missing webhook signature headers.' };
  }

  const tsNum = Number(timestampHeader.trim());
  if (!Number.isFinite(tsNum)) {
    return { valid: false, reason: 'Invalid webhook timestamp header.' };
  }

  // Support both seconds and milliseconds epoch timestamps from Cashfree
  const tsMs = tsNum < 1e12 ? tsNum * 1000 : tsNum;
  if (Math.abs(nowMs - tsMs) > MAX_WEBHOOK_SKEW_MS) {
    return { valid: false, reason: 'Webhook timestamp outside allowed replay window.' };
  }

  const expected = createHmac('sha256', webhookSecret)
    .update(timestampHeader.trim() + rawBody)
    .digest('base64');

  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(signatureHeader.trim(), 'utf8');

  if (expectedBuf.length !== receivedBuf.length) {
    return { valid: false, reason: 'Invalid webhook signature.' };
  }

  if (!timingSafeEqual(expectedBuf, receivedBuf)) {
    return { valid: false, reason: 'Invalid webhook signature.' };
  }

  return { valid: true };
}
