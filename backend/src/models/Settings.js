const mongoose = require('mongoose');

const settingsSchema = new mongoose.Schema(
  {
    // Site Information. Contact fields start empty: the owner enters the real ones in admin
    // Settings, and the storefront shows nothing for a field that is empty.
    siteName: {
      type: String,
      default: 'Vasukriti Jewels',
    },
    siteDescription: {
      type: String,
      default: 'Premium Jewelry Collection',
    },
    contactEmail: {
      type: String,
      trim: true,
      default: '',
    },
    contactPhone: {
      type: String,
      trim: true,
      default: '',
    },
    address: {
      street: { type: String, trim: true, default: '' },
      city: { type: String, trim: true, default: '' },
      state: { type: String, trim: true, default: '' },
      zipCode: { type: String, trim: true, default: '' },
      country: { type: String, trim: true, default: '' },
    },

    // Business Settings
    currency: {
      type: String,
      default: 'INR',
    },
    currencySymbol: {
      type: String,
      default: '₹',
    },
    timezone: {
      type: String,
      default: 'Asia/Kolkata',
    },

    // Tax Configuration
    tax: {
      enabled: {
        type: Boolean,
        default: true,
      },
      gstRate: {
        type: Number,
        default: 3,
        min: 0,
        max: 100,
      },
      includedInPrice: {
        type: Boolean,
        default: false,
      },
    },

    // Shipping Configuration
    shipping: {
      enabled: {
        type: Boolean,
        default: true,
      },
      freeShippingThreshold: {
        type: Number,
        default: 5000,
      },
      defaultShippingCharge: {
        type: Number,
        default: 100,
      },
      estimatedDeliveryDays: {
        min: { type: Number, default: 3 },
        max: { type: Number, default: 7 },
      },
      // Days the shop needs to pack an order before the courier collects it. Added to the
      // courier's delivery estimate when Shiprocket gives the dates (utils/deliveryCheck.js).
      dispatchDays: { type: Number, default: 1, min: 0, max: 10 },
      // Book the Shiprocket shipment by itself (default courier) when an order is confirmed
      autoCreateShipment: { type: Boolean, default: false },
      // The parcel Shiprocket is told about, for pieces without their own weight or size
      package: {
        defaultWeightGrams: { type: Number, default: 100, min: 1, max: 30000 },
        packagingWeightGrams: { type: Number, default: 50, min: 0, max: 5000 },
        lengthCm: { type: Number, default: 15, min: 0.5, max: 200 },
        breadthCm: { type: Number, default: 12, min: 0.5, max: 200 },
        heightCm: { type: Number, default: 6, min: 0.5, max: 200 },
      },
    },

    // Payment options shown at checkout. The Razorpay and mail credentials are not settings:
    // they are read from the server's environment only (Render), never stored here.
    paymentGateways: {
      cod: {
        enabled: {
          type: Boolean,
          default: true,
        },
        minOrderAmount: {
          type: Number,
          default: 0,
        },
        maxOrderAmount: {
          type: Number,
          default: 50000,
        },
      },
    },

    // Order Settings
    order: {
      orderPrefix: {
        type: String,
        default: 'VKJ',
      },
      minOrderAmount: {
        type: Number,
        default: 500,
      },
      autoConfirmOrders: {
        type: Boolean,
        default: false,
      },
      allowCancellation: {
        type: Boolean,
        default: true,
      },
      cancellationPeriodHours: {
        type: Number,
        default: 24,
      },
    },

    // Inventory Settings
    inventory: {
      lowStockThreshold: {
        type: Number,
        default: 10,
      },
      allowBackorders: {
        type: Boolean,
        default: false,
      },
      autoReduceStock: {
        type: Boolean,
        default: true,
      },
    },

    // Social Media Links
    socialMedia: {
      facebook: { type: String, trim: true, default: '' },
      instagram: { type: String, trim: true, default: '' },
      twitter: { type: String, trim: true, default: '' },
      youtube: { type: String, trim: true, default: '' },
      pinterest: { type: String, trim: true, default: '' },
    },

    // SEO Settings
    seo: {
      metaTitle: String,
      metaDescription: String,
      metaKeywords: [String],
      googleAnalyticsId: String,
      facebookPixelId: String,
    },

    // Maintenance Mode
    maintenance: {
      enabled: {
        type: Boolean,
        default: false,
      },
      message: {
        type: String,
        default: 'We are currently under maintenance. Please check back soon.',
      },
    },

    // Brand Story Content
    brandStory: {
      image: {
        type: String,
        default: '/images/brand-story.png',
      },
      heading: {
        type: String,
        default: 'Crafting Timeless Elegance',
      },
      paragraph1: {
        type: String,
        default: 'Handcrafted jewellery inspired by tradition, designed for today.',
      },
      paragraph2: {
        type: String,
        default: 'Our master artisans blend traditional Indian jewelry-making techniques with contemporary aesthetics, creating pieces that transcend generations.',
      },
      features: [{
        icon: {
          type: String,
          default: 'Gem',
        },
        title: String,
        description: String,
      }],
      ctaText: {
        type: String,
        default: 'Discover Our Story',
      },
      ctaLink: {
        type: String,
        default: '/about',
      },
    },
  },
  {
    timestamps: true,
  }
);

// Ensure only one settings document exists
settingsSchema.statics.getSettings = async function () {
  let settings = await this.findOne();
  if (!settings) {
    settings = await this.create({});
  }
  return settings;
};

settingsSchema.statics.updateSettings = async function (updates) {
  let settings = await this.findOne();
  if (!settings) {
    settings = await this.create(updates);
  } else {
    Object.assign(settings, updates);
    await settings.save();
  }
  return settings;
};

module.exports = mongoose.model('Settings', settingsSchema);
