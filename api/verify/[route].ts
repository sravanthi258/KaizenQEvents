import verifyCertificateHandler from '../_handlers/verify/certificates.js';
import verifyPassHandler from '../_handlers/verify/passes.js';
import { createRouteDispatcher } from '../_lib/router.js';

const dispatch = createRouteDispatcher([
  ['certificates', verifyCertificateHandler],
  ['passes', verifyPassHandler],
]);

export default dispatch;
