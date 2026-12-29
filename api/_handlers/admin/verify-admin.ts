// GET /api/admin/verify-admin
// Strict admin-only endpoint: rejects unauthenticated callers (401) as well as
// student and organizer accounts (403). Succeeds only for verified `admin` custom claim.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../../_lib/authMiddleware.js';
import { applySecurityHeaders, handleCors, requireMethod } from '../../_lib/http.js';

const verifyAdmin = requireAdmin(async (_req, res, user) => {
  res.status(200).json({
    ok: true,
    verified: true,
    uid: user.uid,
    email: user.email,
    role: user.role,
  });
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);

  if (handleCors(req, res, ['GET'])) {
    return;
  }

  if (!requireMethod(req, res, ['GET'])) {
    return;
  }

  await verifyAdmin(req, res);
}
