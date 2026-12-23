/**
 * Which orders count as revenue: paid online (paymentStatus 'completed'), or cash on delivery
 * once delivered. Cancelled orders never count, even if they were paid (they await a refund).
 */
const REVENUE_MATCH = Object.freeze({
  orderStatus: { $ne: 'cancelled' },
  $or: [{ paymentStatus: 'completed' }, { paymentMethod: 'cod', orderStatus: 'delivered' }],
});

/** The same rule as REVENUE_MATCH, as an aggregation expression for $cond. */
const REVENUE_EXPR = Object.freeze({
  $and: [
    { $ne: ['$orderStatus', 'cancelled'] },
    {
      $or: [
        { $eq: ['$paymentStatus', 'completed'] },
        { $and: [{ $eq: ['$paymentMethod', 'cod'] }, { $eq: ['$orderStatus', 'delivered'] }] },
      ],
    },
  ],
});

module.exports = { REVENUE_MATCH, REVENUE_EXPR };
