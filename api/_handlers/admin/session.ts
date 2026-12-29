// GET /api/admin/session
// Protected server-side RBAC check for the Admin & Organizer portal.
// Returns authoritative permissions derived strictly from verified Firebase custom claims.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireOrganizerOrAdmin } from '../../_lib/authMiddleware.js';
import { applySecurityHeaders, handleCors, requireMethod } from '../../_lib/http.js';

const getAdminSession = requireOrganizerOrAdmin(async (_req, res, user) => {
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
    permissions: {
      canViewDashboard: true,
      canViewBootcamps: true,
      canViewAnalytics: true,
      canManageEvents: user.isAdmin,
      canViewLogins: user.isAdmin,
      canManageSettings: user.isAdmin,
      canManageRoles: user.isAdmin,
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

  await getAdminSession(req, res);
}
