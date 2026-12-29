// POST /api/payments/create-order — DISABLED
// Cashfree / online payment gateway is disabled. Returns HTTP 503 without reading
// any payment gateway environment variables or creating pending orders.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applySecurityHeaders, handleCors, requireMethod, sendError } from '../../_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);

  if (handleCors(req, res, ['POST'])) {
    return;
  }

  if (!requireMethod(req, res, ['POST'])) {
    return;
  }

  sendError(res, 503, 'PAYMENTS_DISABLED', 'Online payments disabled');
}
