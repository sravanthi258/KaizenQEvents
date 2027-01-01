import announcementsHandler from '../_handlers/admin/announcements.js';
import auditLogsHandler from '../_handlers/admin/audit-logs.js';
import couponsHandler from '../_handlers/admin/coupons.js';
import eventsHandler from '../_handlers/admin/events.js';
import metricsHandler from '../_handlers/admin/metrics.js';
import moderationHandler from '../_handlers/admin/moderation.js';
import sessionHandler from '../_handlers/admin/session.js';
import verifyAdminHandler from '../_handlers/admin/verify-admin.js';
import { createRouteDispatcher } from '../_lib/router.js';

const dispatch = createRouteDispatcher([
  ['session', sessionHandler],
  ['verify-admin', verifyAdminHandler],
  ['events', eventsHandler],
  ['coupons', couponsHandler],
  ['moderation', moderationHandler],
  ['audit-logs', auditLogsHandler],
  ['metrics', metricsHandler],
  ['announcements', announcementsHandler],
]);

export default dispatch;
