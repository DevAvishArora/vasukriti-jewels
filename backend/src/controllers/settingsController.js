const Settings = require('../models/Settings');
const { pickFields } = require('../utils/bodyFields');
const { isMailConfigured } = require('../config/email');
const { isShiprocketConfigured, isWebhookConfigured } = require('../utils/shiprocket');

/**
 * Whether each server-side credential is set in the environment (Render), never its value.
 * Payment and email keys are not settings: the admin page shows only this status.
 */
const serverKeyStatus = (env = process.env) => ({
  razorpay: Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET),
  razorpayWebhook: Boolean(env.RAZORPAY_WEBHOOK_SECRET),
  email: isMailConfigured(),
  googleSignIn: Boolean(env.GOOGLE_CLIENT_ID),
  shiprocket: isShiprocketConfigured(env),
  shiprocketWebhook: isWebhookConfigured(env),
});

/**
 * The settings sections an admin may save. The settings form sends back the whole document it
 * loaded, so ids, timestamps and anything else are ignored rather than refused.
 */
const SETTINGS_SECTIONS = Object.freeze([
  'siteName',
  'siteDescription',
  'contactEmail',
  'contactPhone',
  'address',
  'currency',
  'currencySymbol',
  'timezone',
  'tax',
  'shipping',
  'paymentGateways',
  'order',
  'inventory',
  'socialMedia',
  'seo',
  'maintenance',
  'brandStory',
]);

/**
 * The settings as the admin panel sees them: only the sections the schema names (a stored
 * document can still carry fields removed from the schema, such as an old credential, and those
 * never leave the server), plus the server's key status.
 */
const toClient = (settings) => {
  const plain = settings.toObject({ versionKey: false });
  const data = { _id: plain._id, createdAt: plain.createdAt, updatedAt: plain.updatedAt };
  for (const section of SETTINGS_SECTIONS) {
    if (plain[section] !== undefined) data[section] = plain[section];
  }
  data.paymentGateways = { cod: plain.paymentGateways?.cod };
  data.serverKeys = serverKeyStatus();
  return data;
};

/**
 * @desc    Get all settings
 * @route   GET /api/settings
 * @access  Private/Admin
 */
exports.getSettings = async (req, res, next) => {
  try {
    const settings = await Settings.getSettings();
    res.status(200).json({
      success: true,
      data: toClient(settings),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update settings
 * @route   PUT /api/settings
 * @access  Private/Admin
 */
exports.updateSettings = async (req, res, next) => {
  try {
    const updates = pickFields(req.body, SETTINGS_SECTIONS);
    const settings = await Settings.updateSettings(updates);
    res.status(200).json({
      success: true,
      data: toClient(settings),
      message: 'Settings updated successfully',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get public settings (non-sensitive data)
 * @route   GET /api/settings/public
 * @access  Public
 */
exports.getPublicSettings = async (req, res, next) => {
  try {
    const settings = await Settings.getSettings();

    // Return only public-safe settings
    const publicSettings = {
      siteName: settings.siteName,
      siteDescription: settings.siteDescription,
      contactEmail: settings.contactEmail,
      contactPhone: settings.contactPhone,
      address: settings.address,
      currency: settings.currency,
      currencySymbol: settings.currencySymbol,
      tax: {
        enabled: settings.tax.enabled,
        gstRate: settings.tax.gstRate,
        includedInPrice: settings.tax.includedInPrice,
      },
      shipping: {
        enabled: settings.shipping.enabled,
        freeShippingThreshold: settings.shipping.freeShippingThreshold,
        defaultShippingCharge: settings.shipping.defaultShippingCharge,
        estimatedDeliveryDays: settings.shipping.estimatedDeliveryDays,
      },
      // Whether shoppers can check delivery to their PIN code (Shiprocket set up on the server)
      deliveryCheck: isShiprocketConfigured(),
      paymentGateways: {
        cod: {
          enabled: settings.paymentGateways.cod.enabled,
          minOrderAmount: settings.paymentGateways.cod.minOrderAmount,
          maxOrderAmount: settings.paymentGateways.cod.maxOrderAmount,
        },
      },
      order: {
        orderPrefix: settings.order.orderPrefix,
        minOrderAmount: settings.order.minOrderAmount,
        allowCancellation: settings.order.allowCancellation,
        cancellationPeriodHours: settings.order.cancellationPeriodHours,
      },
      socialMedia: settings.socialMedia,
      seo: {
        metaTitle: settings.seo.metaTitle,
        metaDescription: settings.seo.metaDescription,
        metaKeywords: settings.seo.metaKeywords,
      },
      maintenance: settings.maintenance,
    };

    res.status(200).json({
      success: true,
      data: publicSettings,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update specific setting section
 * @route   PATCH /api/settings/:section
 * @access  Private/Admin
 */
exports.updateSettingsSection = async (req, res, next) => {
  try {
    const { section } = req.params;
    // The route wraps the body as { [section]: value } to validate it like PUT
    const updates = req.body[section];

    // brandStory has its own route (POST /cms/brand-story)
    if (section === 'brandStory' || !SETTINGS_SECTIONS.includes(section)) {
      res.status(400);
      throw new Error('Invalid settings section');
    }

    const settings = await Settings.getSettings();
    settings[section] = updates;
    await settings.save();

    res.status(200).json({
      success: true,
      data: toClient(settings),
      message: `${section} settings updated successfully`,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Reset settings to default
 * @route   POST /api/settings/reset
 * @access  Private/Admin
 */
exports.resetSettings = async (req, res, next) => {
  try {
    // Delete existing settings
    await Settings.deleteMany({});

    // Create new default settings
    const settings = await Settings.create({});

    res.status(200).json({
      success: true,
      data: toClient(settings),
      message: 'Settings reset to default values',
    });
  } catch (error) {
    next(error);
  }
};
