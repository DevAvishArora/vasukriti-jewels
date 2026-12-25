/**
 * Shiprocket shipment status codes, and what each means for the shop.
 *
 * The codes are Shiprocket's shipment status ids (guide "Tracking statuses",
 * https://apidocs.shiprocket.in/guides/tracking-statuses/): the webhook's `shipment_status_id`,
 * each scan's `sr-status`, and the tracking API's `tracking_data.shipment_status`. The webhook's
 * `current_status_id` is an ORDER status from another list and is never read here.
 *
 * Each code maps to a stage. The stage decides the shop order's status (only forward, along the
 * admin's own transitions) and whether the admin must look at the order (`attention`):
 *   booked            AWB, label, pickup booked or queued: the order is 'processing'
 *   pickup_problem    the pickup failed or was rescheduled: flagged, still 'processing'
 *   picked_up, in_transit, out_for_delivery, undelivered: the order is 'shipped'
 *   delivered         the order is 'delivered' (deliveredAt from Shiprocket's delivery date)
 *   rto, rto_delivered  the parcel is coming back / came back: flagged; once back, the admin may
 *                     cancel the order (utils/orderStatus.js canMoveOrder)
 *   lost              lost, damaged, destroyed, disposed of: flagged for a claim
 *   problem           partly delivered, untraceable: flagged
 *   cancelled         the shipment was cancelled (in Shiprocket or by the shop)
 *   cancel_requested  cancellation asked after the pickup was booked
 * An unknown code keeps the current stage and is shown with Shiprocket's label: Shiprocket says
 * new statuses can be added and an unknown one must be treated as not final.
 */

const STAGE_BY_CODE = new Map([
  ...[1, 2, 3, 4, 5, 11, 15, 19, 27, 52, 59, 60, 61, 62, 63, 67].map((c) => [c, 'booked']),
  ...[13, 20, 71, 72].map((c) => [c, 'pickup_problem']),
  [42, 'picked_up'],
  ...[6, 18, 22, 38, 39, 48, 49, 50, 51, 54, 55, 56, 57, 73, 84, 85, 86, 90].map((c) => [c, 'in_transit']),
  [17, 'out_for_delivery'],
  ...[21, 77].map((c) => [c, 'undelivered']),
  ...[7, 26, 96].map((c) => [c, 'delivered']),
  ...[9, 40, 41, 46, 74, 75, 78, 91].map((c) => [c, 'rto']),
  ...[10, 14].map((c) => [c, 'rto_delivered']),
  ...[12, 24, 25, 44, 87, 93].map((c) => [c, 'lost']),
  ...[23, 76].map((c) => [c, 'problem']),
  ...[8, 45].map((c) => [c, 'cancelled']),
  [16, 'cancel_requested'],
]);

/** Stages after which nothing changes the shipment any more. */
const FINAL_STAGES = new Set(['delivered', 'rto_delivered', 'lost', 'cancelled']);

/** Stages in which the parcel is still at the shop: the shipment can be cancelled. */
const BEFORE_PICKUP_STAGES = new Set(['created', 'booked', 'pickup_problem', 'cancel_requested']);

/** The shop order status a stage moves the order to (forward only), or null. */
const ORDER_STATUS_BY_STAGE = Object.freeze({
  booked: 'processing',
  pickup_problem: 'processing',
  picked_up: 'shipped',
  in_transit: 'shipped',
  out_for_delivery: 'shipped',
  undelivered: 'shipped',
  delivered: 'delivered',
});

/** What the customer reads for a stage (never a promise the courier did not make). */
const CUSTOMER_LABEL = Object.freeze({
  created: 'Preparing your parcel',
  booked: 'Packed, waiting for the courier',
  pickup_problem: 'Packed, waiting for the courier',
  cancel_requested: 'Preparing your parcel',
  picked_up: 'Picked up by the courier',
  in_transit: 'On the way',
  out_for_delivery: 'Out for delivery',
  undelivered: 'Delivery attempted: the courier will try again',
  delivered: 'Delivered',
  rto: 'Returning to us',
  rto_delivered: 'Returned to us',
  lost: 'There is a problem with this delivery: we will contact you',
  problem: 'There is a problem with this delivery: we will contact you',
  cancelled: 'Shipment cancelled',
});

/** What the admin is asked to look at, per stage (null: nothing to do). */
const attentionFor = (stage, { undeliveredReason, pickupReason } = {}) => {
  switch (stage) {
    case 'pickup_problem':
      return `The courier could not pick up the parcel${pickupReason ? `: ${pickupReason}` : ''}. Check the pickup in Shiprocket.`;
    case 'undelivered':
      return `A delivery attempt failed${undeliveredReason ? `: ${undeliveredReason}` : ''}. The courier usually tries again; you can act on it in Shiprocket (NDR).`;
    case 'rto':
      return 'The parcel is coming back to you (RTO).';
    case 'rto_delivered':
      return 'The parcel came back to you. You can now cancel the order to put the pieces back into stock.';
    case 'lost':
      return 'Shiprocket reports the parcel lost, damaged or destroyed. Raise a claim in Shiprocket.';
    case 'problem':
      return 'Shiprocket reports a problem with this delivery (partly delivered or untraceable). Check it in Shiprocket.';
    default:
      return null;
  }
};

/** The stage of a Shiprocket shipment status code, or null for a code the shop does not know. */
const stageOf = (code) => STAGE_BY_CODE.get(Number(code)) ?? null;

/** "OUT FOR DELIVERY" → "Out for delivery" (Shiprocket's labels change case between fields). */
const tidyLabel = (label) => {
  const text = typeof label === 'string' ? label.replace(/_/g, ' ').replace(/\s+/g, ' ').trim() : '';
  if (!text || text === 'NA') return '';
  const lower = text.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1).replace(/\brto\b/g, 'RTO').replace(/\bawb\b/g, 'AWB');
};

module.exports = {
  STAGE_BY_CODE,
  FINAL_STAGES,
  BEFORE_PICKUP_STAGES,
  ORDER_STATUS_BY_STAGE,
  CUSTOMER_LABEL,
  attentionFor,
  stageOf,
  tidyLabel,
};
