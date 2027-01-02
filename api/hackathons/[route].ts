import leaderboardHandler from '../_handlers/hackathons/leaderboard.js';
import mentorRequestsHandler from '../_handlers/hackathons/mentor-requests.js';
import mentorsHandler from '../_handlers/hackathons/mentors.js';
import projectsHandler from '../_handlers/hackathons/projects.js';
import resourcesHandler from '../_handlers/hackathons/resources.js';
import submitProjectHandler from '../_handlers/hackathons/submit.js';
import teamsHandler from '../_handlers/hackathons/teams.js';
import { createRouteDispatcher } from '../_lib/router.js';

const dispatch = createRouteDispatcher([
  ['submit', submitProjectHandler],
  ['teams', teamsHandler],
  ['resources', resourcesHandler],
  ['mentors', mentorsHandler],
  ['mentor-requests', mentorRequestsHandler],
  ['projects', projectsHandler],
  ['leaderboard', leaderboardHandler],
]);

export default dispatch;
