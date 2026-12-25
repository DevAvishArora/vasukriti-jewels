/**
 * The order status rules every writer shares: the admin's status moves (orderController), the
 * tracking updates from Shiprocket (utils/shipments.js) and the shipment flow itself.
 */

/**
 * The order status moves an admin may make. 'cancelled' and 'delivered' are final:
 * leaving 'cancelled' would need the stock taken again, so it is not allowed.
 */
const ORDER_TRANSITIONS = Object.freeze({
  pending: ['confirmed', 'processing', 'shipped', 'cancelled'],
  confirmed: ['processing', 'shipped', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
});

const canTransition = (from, to) => (ORDER_TRANSITIONS[from] || []).includes(to);

/**
 * Whether `order` may move to `to`. On top of ORDER_TRANSITIONS, a shipped order whose parcel
 * Shiprocket reports delivered back to the shop (RTO delivered) may be cancelled: the pieces are
 * back on the shelf, so cancelling puts them back into stock, which is what the owner needs.
 */
const canMoveOrder = (order, to) =>
  canTransition(order.orderStatus, to) ||
  (order.orderStatus === 'shipped' && to === 'cancelled' && order.shipment?.status === 'rto_delivered');

/** Statuses that commit to sending the order; an online order must be paid first. */
const FULFILMENT_STATUSES = new Set(['confirmed', 'processing', 'shipped', 'delivered']);

/**
 * Why an order may not move to `status` yet, or null. An online (Razorpay) order is sent only
 * once its payment is confirmed: otherwise a shopper who closed the payment window would get the
 * piece for nothing.
 */
const fulfilmentRefusal = (order, status) =>
  FULFILMENT_STATUSES.has(status) && order.paymentMethod === 'razorpay' && order.paymentStatus !== 'completed'
    ? 'This order is paid online and its payment is not confirmed yet. Confirm the payment before sending it.'
    : null;

module.exports = { ORDER_TRANSITIONS, FULFILMENT_STATUSES, canTransition, canMoveOrder, fulfilmentRefusal };
