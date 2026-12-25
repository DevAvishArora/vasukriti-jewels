const Settings = require('../models/Settings');
const { pickFields, isPlainObject } = require('../utils/bodyFields');

/**
 * Settings fields that hold credentials. They are write-only: no response ever contains them.
 * Each answer carries `<field>Set: true|false` beside where the field would be, and a save that
 * leaves one empty (or out) keeps the stored value.
 */
const SECRET_PATHS = Object.freeze([
  ['paymentGateways', 'razorpay', 'keySecret'],
  ['paymentGateways', 'stripe', 'secretKey'],
  ['email', 'smtp', 'password'],
  ['email', 'sendgrid', 'apiKey'],
  ['email', 'mailgun', 'apiKey'],
]);

const storedSecret = (settings, path) => {
  const value = path.reduce((node, key) => (node == null ? undefined : node[key]), settings);
  return typeof value === 'string' && value !== '' ? value : undefined;
};

/** The settings as the admin panel sees them: every secret replaced by a `<field>Set` flag. */
const toClient = (settings) => {
  const plain = settings.toObject({ versionKey: false });
  for (const path of SECRET_PATHS) {
    const leaf = path.at(-1);
    const isSet = storedSecret(settings, path) !== undefined;
    let parent = plain;
    for (const key of path.slice(0, -1)) {
      if (!isPlainObject(parent[key])) parent[key] = {};
      parent = parent[key];
    }
    delete parent[leaf];
    parent[`${leaf}Set`] = isSet;
  }
  return plain;
};

/**
 * Makes an update keep the stored secrets it does not replace. A section sent without a secret,
 * or with it empty, gets the stored value put back (a nested section is replaced as a whole on
 * save, so leaving it out would erase it). `<field>Set` flags sent back by the form are dropped.
 * @param {object} updates top-level settings sections about to be saved (changed in place)
 */
const keepUnreplacedSecrets = (updates, settings) => {
  for (const path of SECRET_PATHS) {
    if (!isPlainObject(updates[path[0]])) continue;
    const leaf = path.at(-1);
    let parent = updates;
    for (const key of path.slice(0, -1)) {
      if (!isPlainObject(parent[key])) parent[key] = {};
      parent = parent[key];
    }
    delete parent[`${leaf}Set`];
    const sent = parent[leaf];
    if (typeof sent === 'string' && sent.trim() !== '') {
      parent[leaf] = sent.trim();
      continue;
    }
    const stored = settings ? storedSecret(settings, path) : undefined;
    if (stored !== undefined) parent[leaf] = stored;
    else delete parent[leaf];
  }
  return updates;
};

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
  'email',
  'order',
  'inventory',
  'socialMedia',
  'seo',
  'maintenance',
  'brandStory',
]);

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
    keepUnreplacedSecrets(updates, await Settings.findOne());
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
      paymentGateways: {
        cod: {
          enabled: settings.paymentGateways.cod.enabled,
          minOrderAmount: settings.paymentGateways.cod.minOrderAmount,
          maxOrderAmount: settings.paymentGateways.cod.maxOrderAmount,
        },
        razorpay: {
          enabled: settings.paymentGateways.razorpay.enabled,
          keyId: settings.paymentGateways.razorpay.keyId,
        },
        stripe: {
          enabled: settings.paymentGateways.stripe.enabled,
          publishableKey: settings.paymentGateways.stripe.publishableKey,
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
    settings[section] = keepUnreplacedSecrets({ [section]: updates }, settings)[section];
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
