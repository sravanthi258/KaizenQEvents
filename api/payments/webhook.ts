// POST /api/payments/webhook — DISABLED
// Cashfree / online payment gateway is disabled. Returns HTTP 503 without reading
// any payment gateway environment variables or modifying Firestore orders.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applySecurityHeaders, requireMethod, sendError } from '../_lib/http.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);

  if (!requireMethod(req, res, ['POST'])) {
    return;
  }

  sendError(res, 503, 'PAYMENTS_DISABLED', 'Online payments disabled');
}
