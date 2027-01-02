import announcementsHandler from '../_handlers/ops/announcements.js';
import authMeHandler from '../_handlers/ops/auth-me.js';
import certificatesHandler from '../_handlers/ops/certificates.js';
import cleanupPendingOrdersHandler from '../_handlers/ops/cleanup-pending-orders.js';
import healthHandler from '../_handlers/ops/health.js';
import myRegistrationsHandler from '../_handlers/ops/my-registrations.js';
import notificationsHandler from '../_handlers/ops/notifications.js';
import { createRouteDispatcher } from '../_lib/router.js';

const dispatch = createRouteDispatcher([
  ['health', healthHandler],
  ['auth-me', authMeHandler],
  ['cleanup-pending-orders', cleanupPendingOrdersHandler],
  ['my-registrations', myRegistrationsHandler],
  ['announcements', announcementsHandler],
  ['notifications', notificationsHandler],
  ['certificates', certificatesHandler],
]);

export default dispatch;
