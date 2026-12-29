// GET /api/auth/me
// Verifies the caller's Firebase ID token server-side and returns authoritative role claims.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAuth } from '../../_lib/authMiddleware.js';
import { applySecurityHeaders, handleCors, requireMethod } from '../../_lib/http.js';

const getCurrentUser = requireAuth(async (_req, res, user) => {
  res.status(200).json({
    ok: true,
    user: {
      uid: user.uid,
      email: user.email,
      emailVerified: user.emailVerified,
      role: user.role,
      isAdmin: user.isAdmin,
      isOrganizer: user.isOrganizer,
    },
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

  await getCurrentUser(req, res);
}
