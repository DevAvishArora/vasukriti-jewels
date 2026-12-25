/**
 * Where the customer will be told about automatic shipping updates.
 *
 * Shiprocket's tracking moves an order to 'shipped' and 'delivered' by itself (utils/shipments.js);
 * emailing the customer about those moves is a later task, so for now this only records that the
 * moment happened. When the emails are built, send them from here: the order passed in is the
 * updated order (with `user` as an id and `guest` for guest orders), and `event` is 'shipped' or
 * 'delivered'. The admin's own status changes keep sending their email (orderController).
 *
 * Nothing about the customer is logged: only the order number and the event.
 */
const logger = require('./logger');

/**
 * @param {{ orderNumber: string }} order the order after the move
 * @param {'shipped'|'delivered'} event
 * @returns {Promise<void>}
 */
const notifyShipmentProgress = async (order, event) => {
  logger.info(`Order ${order.orderNumber} is ${event} (Shiprocket tracking); customer email for automatic updates is not built yet`);
};

module.exports = { notifyShipmentProgress };
