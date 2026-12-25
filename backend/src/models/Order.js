const mongoose = require('mongoose');
const { generateOrderNumber } = require('../utils/orderNumber');

const orderItemSchema = new mongoose.Schema({
  product: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    required: true,
  },
  name: {
    type: String,
    required: true,
  },
  // A product may have no images yet: an empty string is allowed
  image: {
    type: String,
    default: '',
  },
  price: {
    type: Number,
    required: true,
  },
  quantity: {
    type: Number,
    required: true,
    min: 1,
  },
  subtotal: {
    type: Number,
    required: true,
  },
});

const shippingAddressSchema = new mongoose.Schema({
  fullName: {
    type: String,
    required: true,
  },
  phone: {
    type: String,
    required: true,
  },
  addressLine1: {
    type: String,
    required: true,
  },
  addressLine2: String,
  city: {
    type: String,
    required: true,
  },
  state: {
    type: String,
    required: true,
  },
  pincode: {
    type: String,
    required: true,
  },
});

const statusHistorySchema = new mongoose.Schema({
  status: {
    type: String,
    required: true,
  },
  timestamp: {
    type: Date,
    default: Date.now,
  },
  note: String,
});

const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    items: [orderItemSchema],
    shippingAddress: {
      type: shippingAddressSchema,
      required: true,
    },
    paymentMethod: {
      type: String,
      enum: ['razorpay', 'cod'],
      required: true,
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'completed', 'failed', 'refunded'],
      default: 'pending',
    },
    paymentDetails: {
      razorpayOrderId: String,
      // Amount of the Razorpay order, in paise, as sent to Razorpay
      razorpayAmount: Number,
      razorpayPaymentId: String,
      razorpaySignature: String,
      // How the payment was confirmed: 'checkout' (client verify call) or 'webhook'
      confirmedBy: String,
      // The last failure Razorpay reported for an attempt (payment.failed), for support
      lastFailureReason: String,
    },
    // Refunds Razorpay processed for this order's payment (refund.processed webhook), once each
    refunds: [
      {
        _id: false,
        refundId: { type: String, required: true },
        amount: { type: Number, required: true }, // paise
        processedAt: { type: Date, default: Date.now },
      },
    ],
    refundedAmount: { type: Number, default: 0 }, // paise
    paidAt: Date,
    // A payment that arrived after the order was cancelled: recorded, not applied, for an admin to refund
    refundRequired: {
      type: Boolean,
      default: false,
    },
    orderStatus: {
      type: String,
      enum: ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'],
      default: 'pending',
    },
    statusHistory: [statusHistorySchema],
    subtotal: {
      type: Number,
      required: true,
    },
    discount: {
      type: Number,
      default: 0,
    },
    couponCode: String,
    // The coupon this order used up, so cancelling or expiring the order can give the use back
    coupon: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Coupon',
    },
    // Set once the coupon use has been given back, so it is never given back twice
    couponReleased: {
      type: Boolean,
      default: false,
    },
    shippingCharge: {
      type: Number,
      default: 0,
    },
    tax: {
      type: Number,
      default: 0,
    },
    totalAmount: {
      type: Number,
      required: true,
    },
    trackingNumber: String,
    courier: String,
    estimatedDelivery: Date,
    deliveredAt: Date,
    cancelledAt: Date,
    cancellationReason: String,
    notes: String,
  },
  {
    timestamps: true,
  }
);

// Indexes (orderNumber is indexed by its unique: true)
orderSchema.index({ 'paymentDetails.razorpayOrderId': 1 }, { sparse: true });
// Finds unpaid online orders to expire
orderSchema.index({ paymentMethod: 1, paymentStatus: 1, orderStatus: 1, createdAt: 1 });
orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ orderStatus: 1 });
orderSchema.index({ paymentStatus: 1 });
orderSchema.index({ createdAt: -1 });

// Generate order number before saving
orderSchema.pre('save', async function () {
  if (this.isNew) {
    // Checkout sets its own number (createWithUniqueOrderNumber); anything else gets one here
    if (!this.orderNumber) this.orderNumber = generateOrderNumber();

    // Add initial status to history, whoever chose the number
    if (this.statusHistory.length === 0) {
      this.statusHistory.push({
        status: this.orderStatus,
        timestamp: new Date(),
        note: 'Order placed',
      });
    }
  }
});

// Update status history when order status changes
orderSchema.pre('save', function () {
  if (this.isModified('orderStatus') && !this.isNew) {
    this.statusHistory.push({
      status: this.orderStatus,
      timestamp: new Date(),
    });
  }
});

const Order = mongoose.model('Order', orderSchema);

module.exports = Order;
