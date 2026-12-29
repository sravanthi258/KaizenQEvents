import authMeHandler from '../_handlers/ops/auth-me.js';
import cleanupPendingOrdersHandler from '../_handlers/ops/cleanup-pending-orders.js';
import healthHandler from '../_handlers/ops/health.js';
import { createRouteDispatcher } from '../_lib/router.js';

const dispatch = createRouteDispatcher([
  ['health', healthHandler],
  ['auth-me', authMeHandler],
  ['cleanup-pending-orders', cleanupPendingOrdersHandler],
]);

export default dispatch;
