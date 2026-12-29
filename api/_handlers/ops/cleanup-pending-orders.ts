// POST /api/cron/cleanup-pending-orders — DISABLED
// Cashfree / online payment gateway is disabled. Returns HTTP 503 cleanly without
// querying Cashfree or expiring any legacy pending orders.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applySecurityHeaders, requireMethod, sendError } from '../../_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);

  if (!requireMethod(req, res, ['POST'])) {
    return;
  }

  sendError(res, 503, 'PAYMENTS_DISABLED', 'Online payments disabled');
}
