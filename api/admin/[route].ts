import analyticsHandler from '../_handlers/admin/analytics.js';
import announcementsHandler from '../_handlers/admin/announcements.js';
import auditLogsHandler from '../_handlers/admin/audit-logs.js';
import certificatesHandler from '../_handlers/admin/certificates.js';
import couponsHandler from '../_handlers/admin/coupons.js';
import eventsHandler from '../_handlers/admin/events.js';
import judgesHandler from '../_handlers/admin/judges.js';
import mentorsHandler from '../_handlers/admin/mentors.js';
import metricsHandler from '../_handlers/admin/metrics.js';
import moderationHandler from '../_handlers/admin/moderation.js';
import resourcesHandler from '../_handlers/admin/resources.js';
import resultsHandler from '../_handlers/admin/results.js';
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
  ['resources', resourcesHandler],
  ['mentors', mentorsHandler],
  ['judges', judgesHandler],
  ['results', resultsHandler],
  ['certificates', certificatesHandler],
  ['analytics', analyticsHandler],
]);

export default dispatch;
