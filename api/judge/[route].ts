import assignmentsHandler from '../_handlers/judge/assignments.js';
import scoresHandler from '../_handlers/judge/scores.js';
import { createRouteDispatcher } from '../_lib/router.js';

const dispatch = createRouteDispatcher([
  ['assignments', assignmentsHandler],
  ['scores', scoresHandler],
]);

export default dispatch;
