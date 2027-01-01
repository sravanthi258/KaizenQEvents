import createTeamHandler from '../_handlers/teams/create.js';
import joinTeamHandler from '../_handlers/teams/join.js';
import manageTeamHandler from '../_handlers/teams/manage.js';
import requestsTeamHandler from '../_handlers/teams/requests.js';
import { createRouteDispatcher } from '../_lib/router.js';

const dispatch = createRouteDispatcher([
  ['create', createTeamHandler],
  ['join', joinTeamHandler],
  ['manage', manageTeamHandler],
  ['requests', requestsTeamHandler],
]);

export default dispatch;
