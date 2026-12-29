import createTeamHandler from '../_handlers/teams/create.js';
import joinTeamHandler from '../_handlers/teams/join.js';
import manageTeamHandler from '../_handlers/teams/manage.js';
import { createRouteDispatcher } from '../_lib/router.js';

const dispatch = createRouteDispatcher([
  ['create', createTeamHandler],
  ['join', joinTeamHandler],
  ['manage', manageTeamHandler],
]);

export default dispatch;
