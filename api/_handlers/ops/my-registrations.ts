// GET /api/registrations/mine (rewritten via vercel.json to /api/ops/my-registrations)
// Returns the authenticated user's own active registrations strictly scoped by
// the server-verified Firebase ID token UID. Never trusts client-supplied uid/email.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAuth } from '../../_lib/authMiddleware.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  requireMethod,
  sendError,
} from '../../_lib/http.js';
import { enforceRateLimit } from '../../_lib/rateLimit.js';
import { attachRequestId, recordLatencyMs, recordMetric } from '../../_lib/telemetry.js';

const ACTIVE_STATUSES = new Set(['confirmed', 'waitlisted']);

function toIsoTimestamp(value: unknown): string | undefined {
  if (!value) return undefined;
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : undefined;
  }
  if (typeof value === 'object') {
    const obj = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof obj.toDate === 'function') {
      const d = obj.toDate();
      return d instanceof Date && Number.isFinite(d.getTime()) ? d.toISOString() : undefined;
    }
    const sec =
      typeof obj.seconds === 'number'
        ? obj.seconds
        : typeof obj._seconds === 'number'
        ? obj._seconds
        : null;
    if (sec !== null && Number.isFinite(sec)) {
      return new Date(sec * 1000).toISOString();
    }
  }
  return undefined;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

const getMyRegistrations = requireAuth(async (req, res, user) => {
  if (
    !enforceRateLimit(req, res, {
      name: 'my_registrations',
      limit: 30,
      windowMs: 60_000,
      uid: user.uid,
    })
  ) {
    return;
  }

  try {
    const db = getAdminDb();
    const snap = await db
      .collection('registrations')
      .where('uid', '==', user.uid)
      .limit(100)
      .get();

    const registrations = snap.docs
      .map((doc) => doc.data() as Record<string, unknown>)
      .filter((data) => ACTIVE_STATUSES.has(String(data.status || '').toLowerCase()))
      .map((data) => {
        const timestamp =
          toIsoTimestamp(data.timestamp) || toIsoTimestamp(data.createdAt);
        return {
          eventId: asString(data.eventId),
          eventTitle: asString(data.eventTitle),
          fullName: asString(data.fullName) || 'Student',
          email: asString(data.email).toLowerCase(),
          phone: asString(data.phone),
          year: asString(data.year),
          college: asString(data.college),
          branch: asString(data.branch),
          ticketId: asString(data.ticketId),
          status: asString(data.status),
          paymentStatus: asString(data.paymentStatus),
          amountPaid: typeof data.amountPaid === 'number' ? data.amountPaid : 0,
          ...(timestamp ? { timestamp } : {}),
        };
      })
      .sort((a, b) => {
        const timeA = a.timestamp ? Date.parse(a.timestamp) : 0;
        const timeB = b.timestamp ? Date.parse(b.timestamp) : 0;
        return timeB - timeA;
      });

    res.status(200).json({ ok: true, registrations });
  } catch (err) {
    recordMetric('errors');
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Registration service is not configured.');
      return;
    }
    sendError(
      res,
      500,
      'REGISTRATIONS_FETCH_FAILED',
      'Unable to load your registrations right now.'
    );
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const startMs = Date.now();
  applySecurityHeaders(res);
  attachRequestId(req, res);
  recordMetric('requests');

  try {
    if (handleCors(req, res, ['GET'])) {
      return;
    }
    if (!requireMethod(req, res, ['GET'])) {
      return;
    }
    await getMyRegistrations(req, res);
  } finally {
    recordLatencyMs(Date.now() - startMs);
  }
}
