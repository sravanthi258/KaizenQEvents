// GET /api/certificates/mine (via /api/ops/certificates)
// Returns authenticated student's own active issued certificates.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAuth } from '../../_lib/authMiddleware.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import { applySecurityHeaders, handleCors, requireMethod, sendError } from '../../_lib/http.js';

const getMyCertsHandler = requireAuth(async (_req, res, user) => {
  try {
    const db = getAdminDb();
    const snap = await db.collection('certificates').where('uid', '==', user.uid).limit(100).get();
    const certificates = snap.docs
      .map((d) => d.data() as Record<string, unknown>)
      .filter((c) => c.revoked !== true)
      .map((c) => ({
        certificateId: String(c.certificateId || ''),
        eventId: String(c.eventId || ''),
        eventTitle: String(c.eventTitle || ''),
        recipientName: String(c.recipientName || ''),
        type: String(c.type || 'participation'),
        placementLabel: String(c.placementLabel || ''),
        template: String(c.template || 'modern'),
        issuedAt: String(c.issuedAt || ''),
        verificationUrl: String(c.verificationUrl || ''),
      }))
      .sort((a, b) => Date.parse(b.issuedAt) - Date.parse(a.issuedAt));
    res.status(200).json({ ok: true, certificates });
  } catch {
    sendError(res, 500, 'CERTIFICATES_FETCH_FAILED', 'Unable to load your certificates.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (handleCors(req, res, ['GET'])) return;
  if (!requireMethod(req, res, ['GET'])) return;
  await getMyCertsHandler(req, res);
}
