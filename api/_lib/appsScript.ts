// Signed server-to-server Google Apps Script mirror helper (optional, non-blocking).
// Google Sheets is a secondary ops mirror ONLY — Firestore is the authoritative source of truth.

import { createHmac } from 'node:crypto';
import { backgroundQueue } from './backgroundQueue.js';
import { getAppsScriptSharedSecret } from './env.js';
import { escapeHtml } from './http.js';
import { isRetryableHttpStatus } from './retry.js';

export interface SignedSyncPayload {
  action: 'registrationConfirmed' | 'paymentRefunded';
  eventId: string;
  eventTitle: string;
  fullName: string;
  email: string;
  phone: string;
  year: string;
  college: string;
  branch: string;
  ticketId: string;
  orderId?: string;
  paymentId?: string;
  amount: number;
  status: string;
  couponCode?: string;
}

export function signAppsScriptBody(rawBody: string, timestamp: string, secret: string): string {
  return createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
}

/**
 * Sends a signed HMAC-SHA256 webhook event to Google Apps Script if configured.
 * Sanitizes string values against HTML injection and never fails the parent payment/registration.
 */
export async function syncToAppsScriptSigned(
  payload: SignedSyncPayload,
  options: { throwOnRetryable?: boolean } = {}
): Promise<boolean> {
  const webhookUrl = (process.env.APPS_SCRIPT_SYNC_URL || '').trim();
  if (!webhookUrl) {
    return false;
  }

  let secret: string;
  try {
    secret = getAppsScriptSharedSecret();
  } catch {
    return false;
  }

  const sanitized: SignedSyncPayload = {
    ...payload,
    eventTitle: escapeHtml(payload.eventTitle),
    fullName: escapeHtml(payload.fullName),
    college: escapeHtml(payload.college),
    branch: escapeHtml(payload.branch),
    year: escapeHtml(payload.year),
  };

  const timestamp = String(Date.now());
  const body = JSON.stringify({ ...sanitized, _timestamp: timestamp });
  const signature = signAppsScriptBody(body, timestamp, secret);

  // Apps Script Web Apps expose query params (`e.parameter`) rather than custom HTTP headers,
  // so pass ts/sig in query string as well as headers for full compatibility.
  const targetUrl = new URL(webhookUrl);
  targetUrl.searchParams.set('ts', timestamp);
  targetUrl.searchParams.set('sig', signature);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(targetUrl.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-KQE-Timestamp': timestamp,
        'X-KQE-Signature': signature,
      },
      body,
      signal: controller.signal,
    });
    if (!response.ok && options.throwOnRetryable && isRetryableHttpStatus(response.status)) {
      const err = new Error(`Apps Script HTTP ${response.status}`) as Error & { status: number };
      err.status = response.status;
      throw err;
    }
    return response.ok;
  } catch (err) {
    if (options.throwOnRetryable) throw err;
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Enqueues a non-critical Apps Script sync through the bounded background queue
 * with concurrency caps, backpressure dropping, and exponential-backoff retries.
 */
export function enqueueAppsScriptSync(payload: SignedSyncPayload): { accepted: boolean; reason?: string } {
  const webhookUrl = (process.env.APPS_SCRIPT_SYNC_URL || '').trim();
  if (!webhookUrl) {
    return { accepted: false, reason: 'NOT_CONFIGURED' };
  }
  const jobId = `${payload.action}_${payload.orderId || payload.ticketId || Date.now()}`;
  return backgroundQueue.enqueue({
    id: jobId,
    kind: `apps_script:${payload.action}`,
    maxRetries: 2,
    run: async () => {
      await syncToAppsScriptSigned(payload, { throwOnRetryable: true });
    },
  });
}
