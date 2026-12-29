// GET /api/health
// Read-only health probe. Never exposes secrets, credentials, or internal configuration values.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { isFirebaseAdminConfigured } from '../../_lib/env.js';
import { applySecurityHeaders, handleCors, requireMethod } from '../../_lib/http.js';

export default function handler(req: VercelRequest, res: VercelResponse): void {
  applySecurityHeaders(res);

  if (handleCors(req, res, ['GET'])) {
    return;
  }

  if (!requireMethod(req, res, ['GET'])) {
    return;
  }

  res.status(200).json({
    ok: true,
    service: 'kaizenq-api',
    timestamp: new Date().toISOString(),
    firebaseConfigured: isFirebaseAdminConfigured(),
  });
}
