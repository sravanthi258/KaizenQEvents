// GET /api/admin/audit-logs?limit=50
// Admin-only immutable audit log viewer (bounded read).

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../../_lib/authMiddleware.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  requireMethod,
  sendError,
} from '../../_lib/http.js';

const getAuditLogsHandler = requireAdmin(async (req, res) => {
  try {
    const rawLimit = Number(Array.isArray(req.query?.limit) ? req.query.limit[0] : req.query?.limit);
    const pageLimit =
      Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(100, Math.floor(rawLimit)) : 50;

    const db = getAdminDb();
    const snap = await db
      .collection('audit_logs')
      .orderBy('createdAtIso', 'desc')
      .limit(pageLimit)
      .get();

    const logs = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    res.status(200).json({ ok: true, logs });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Audit log service is not configured.');
      return;
    }
    sendError(res, 500, 'AUDIT_LOGS_FAILED', 'Unable to load audit logs right now.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);

  if (handleCors(req, res, ['GET'])) {
    return;
  }

  if (!requireMethod(req, res, ['GET'])) {
    return;
  }

  await getAuditLogsHandler(req, res);
}
