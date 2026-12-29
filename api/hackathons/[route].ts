import submitProjectHandler from '../_handlers/hackathons/submit.js';
import teamsHandler from '../_handlers/hackathons/teams.js';
import { createRouteDispatcher } from '../_lib/router.js';

const dispatch = createRouteDispatcher([
  ['submit', submitProjectHandler],
  ['teams', teamsHandler],
]);

export default dispatch;
