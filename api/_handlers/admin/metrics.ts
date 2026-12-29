// GET /api/admin/metrics — admin-only aggregate operational metrics (zero PII or secrets).

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../../_lib/authMiddleware.js';
import { backgroundQueue } from '../../_lib/backgroundQueue.js';
import { publicCache } from '../../_lib/cache.js';
import { applySecurityHeaders, handleCors, requireMethod } from '../../_lib/http.js';
import { getMetricsSnapshot } from '../../_lib/telemetry.js';

const metricsHandler = requireAdmin(async (_req, res) => {
  res.status(200).json({
    ok: true,
    timestamp: new Date().toISOString(),
    scope: 'instance_aggregate',
    telemetry: getMetricsSnapshot(),
    cache: publicCache.stats(),
    backgroundQueue: backgroundQueue.stats(),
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

  await metricsHandler(req, res);
}
