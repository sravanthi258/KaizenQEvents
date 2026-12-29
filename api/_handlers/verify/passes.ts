// GET /api/passes/verify?ticketId=<TICKET_ID>
// Public, redacted pass verification endpoint backed by Firebase Admin SDK.
// SECURITY: Never returns PII such as email, phone, college, branch, year, or payment IDs.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { publicCache, sendNotModifiedIfMatch } from '../../_lib/cache.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import { applySecurityHeaders, handleCors, requireMethod, sendError } from '../../_lib/http.js';
import { enforceRateLimit } from '../../_lib/rateLimit.js';
import { attachRequestId, recordMetric } from '../../_lib/telemetry.js';

const TICKET_ID_PATTERN = /^[A-Za-z0-9-]{4,40}$/;

export interface RedactedPass {
  ticketId: string;
  eventId: string;
  eventTitle: string;
  fullName: string;
  status: string;
  admissionType: 'FREE' | 'PAID' | 'UNKNOWN';
  issuedAt: string | null;
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  attachRequestId(req, res);

  if (handleCors(req, res, ['GET'])) {
    return;
  }

  if (!requireMethod(req, res, ['GET'])) {
    return;
  }

  if (!enforceRateLimit(req, res, { name: 'pass_verify', limit: 30, windowMs: 60_000 })) {
    return;
  }

  const rawTicketId = req.query.ticketId;
  const ticketId = (Array.isArray(rawTicketId) ? rawTicketId[0] : rawTicketId || '')
    .trim()
    .toUpperCase();

  if (!ticketId || !TICKET_ID_PATTERN.test(ticketId)) {
    sendError(res, 400, 'INVALID_TICKET_ID', 'Please provide a valid pass ID.');
    return;
  }

  const cacheKey = `pass:${ticketId}`;
  const cached = publicCache.get<{ ok: true; found: true; pass: RedactedPass }>(cacheKey);
  if (cached) {
    recordMetric('cacheHits');
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120, stale-while-revalidate=300');
    res.setHeader('X-Cache', 'HIT');
    if (sendNotModifiedIfMatch(req, res, cached.etag)) {
      return;
    }
    res.status(200).json(cached.value);
    return;
  }

  recordMetric('cacheMisses');

  try {
    const db = getAdminDb();
    const snapshot = await db
      .collection('registrations')
      .where('ticketId', '==', ticketId)
      .limit(1)
      .get();

    if (snapshot.empty) {
      res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=60');
      res.status(404).json({ ok: true, found: false, pass: null });
      return;
    }

    const doc = snapshot.docs[0].data() as Record<string, unknown>;
    const rawPaymentStatus = typeof doc.paymentStatus === 'string' ? doc.paymentStatus.toLowerCase() : '';
    const admissionType: RedactedPass['admissionType'] =
      rawPaymentStatus === 'paid'
        ? 'PAID'
        : rawPaymentStatus === 'free'
        ? 'FREE'
        : 'UNKNOWN';

    const pass: RedactedPass = {
      ticketId: typeof doc.ticketId === 'string' ? doc.ticketId : ticketId,
      eventId: typeof doc.eventId === 'string' ? doc.eventId : '',
      eventTitle: typeof doc.eventTitle === 'string' ? doc.eventTitle : 'Kaizen Q Event',
      fullName: typeof doc.fullName === 'string' ? doc.fullName : 'Attendee',
      status: typeof doc.status === 'string' && doc.status.trim() ? doc.status.toUpperCase() : 'CONFIRMED',
      admissionType,
      issuedAt: typeof doc.timestamp === 'string' ? doc.timestamp : null,
    };

    const body: { ok: true; found: true; pass: RedactedPass } = { ok: true, found: true, pass };
    const etag = publicCache.set(cacheKey, body, 60_000);
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120, stale-while-revalidate=300');
    res.setHeader('X-Cache', 'MISS');
    if (sendNotModifiedIfMatch(req, res, etag)) {
      return;
    }
    res.status(200).json(body);
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (
      message.includes('Missing required server environment variable') ||
      message.includes('Invalid format for server environment variable')
    ) {
      sendError(res, 503, 'SERVER_DB_NOT_CONFIGURED', 'Pass verification service is not configured.');
      return;
    }
    sendError(res, 500, 'PASS_LOOKUP_FAILED', 'Unable to verify pass right now.');
  }
}
