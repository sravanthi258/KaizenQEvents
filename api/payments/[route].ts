import createOrderHandler from '../_handlers/payments/create-order.js';
import verifyPaymentHandler from '../_handlers/payments/verify.js';
import { createRouteDispatcher } from '../_lib/router.js';

const dispatch = createRouteDispatcher([
  ['create-order', createOrderHandler],
  ['verify', verifyPaymentHandler],
]);

export default dispatch;
