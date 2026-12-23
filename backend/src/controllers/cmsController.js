const PromotionalBar = require('../models/PromotionalBar');
const { setPublicCacheHeaders } = require('../middleware/cache.middleware');
const Settings = require('../models/Settings');
const { parsePagination } = require('../utils/queryHelpers');
const { sendError } = require('../utils/sendError');
const { isPanelUser } = require('../middleware/auth.middleware');
const { pickFields } = require('../utils/bodyFields');

// The fields the promotional-bar form may set; ids, timestamps and the version are the server's
const PROMOTIONAL_BAR_FIELDS = Object.freeze(['messages', 'design', 'isActive', 'isDraft', 'scheduledPublish']);

/** Drafts are shown only to an admin-panel user who asks for them with ?preview=true. */
const wantsDrafts = (req) => req.query.preview === 'true' && isPanelUser(req.user);

// Get active promotional bar
exports.getActivePromotionalBar = async (req, res) => {
  try {
    const query = wantsDrafts(req)
      ? { isDraft: true }
      : { isActive: true, isDraft: false };

    const promotionalBar = await PromotionalBar.findOne(query).sort({ createdAt: -1 }).lean();

    // Cache for 5 minutes
    setPublicCacheHeaders(req, res, 300);
    
    res.status(200).json({
      success: true,
      data: promotionalBar,
    });
  } catch (error) {
    sendError(res, error, 'Failed to fetch promotional bar');
  }
};

// Get all promotional bars (Admin)
exports.getAllPromotionalBars = async (req, res) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 10 });

    const promotionalBars = await PromotionalBar.find()
      .sort({ createdAt: -1 })
      .limit(limit)
      .skip(skip);

    const count = await PromotionalBar.countDocuments();

    res.status(200).json({
      success: true,
      data: {
        promotionalBars,
        totalPages: Math.ceil(count / limit),
        currentPage: page,
        total: count,
      },
    });
  } catch (error) {
    sendError(res, error, 'Failed to fetch promotional bars');
  }
};

// Get promotional bar by ID (Admin)
exports.getPromotionalBarById = async (req, res) => {
  try {
    const promotionalBar = await PromotionalBar.findById(req.params.id);

    if (!promotionalBar) {
      return res.status(404).json({
        success: false,
        message: 'Promotional bar not found',
      });
    }

    res.status(200).json({
      success: true,
      data: promotionalBar,
    });
  } catch (error) {
    sendError(res, error, 'Failed to fetch promotional bar');
  }
};

// Create promotional bar (Admin)
exports.createPromotionalBar = async (req, res) => {
  try {
    const promotionalBar = await PromotionalBar.create(pickFields(req.body, PROMOTIONAL_BAR_FIELDS));

    res.status(201).json({
      success: true,
      message: 'Promotional bar created successfully',
      data: promotionalBar,
    });
  } catch (error) {
    sendError(res, error, 'Failed to create promotional bar');
  }
};

// Update promotional bar (Admin)
exports.updatePromotionalBar = async (req, res) => {
  try {
    const promotionalBar = await PromotionalBar.findByIdAndUpdate(
      req.params.id,
      { $set: pickFields(req.body, PROMOTIONAL_BAR_FIELDS), $inc: { version: 1 } },
      { returnDocument: 'after', runValidators: true }
    );

    if (!promotionalBar) {
      return res.status(404).json({
        success: false,
        message: 'Promotional bar not found',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Promotional bar updated successfully',
      data: promotionalBar,
    });
  } catch (error) {
    sendError(res, error, 'Failed to update promotional bar');
  }
};

// Delete promotional bar (Admin)
exports.deletePromotionalBar = async (req, res) => {
  try {
    const promotionalBar = await PromotionalBar.findByIdAndDelete(req.params.id);

    if (!promotionalBar) {
      return res.status(404).json({
        success: false,
        message: 'Promotional bar not found',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Promotional bar deleted successfully',
    });
  } catch (error) {
    sendError(res, error, 'Failed to delete promotional bar');
  }
};

// Publish promotional bar (Admin)
exports.publishPromotionalBar = async (req, res) => {
  try {
    // Deactivate all active promotional bars
    await PromotionalBar.updateMany({ isActive: true }, { isActive: false });

    // Publish the selected one
    const promotionalBar = await PromotionalBar.findByIdAndUpdate(
      req.params.id,
      { isActive: true, isDraft: false },
      { returnDocument: 'after' }
    );

    if (!promotionalBar) {
      return res.status(404).json({
        success: false,
        message: 'Promotional bar not found',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Promotional bar published successfully',
      data: promotionalBar,
    });
  } catch (error) {
    sendError(res, error, 'Failed to publish promotional bar');
  }
};

// @desc    Get brand story content
// @route   GET /api/cms/brand-story
// @access  Public
exports.getBrandStory = async (req, res) => {
  try {
    const settings = await Settings.findOne().lean();
    
    const brandStory = {
      image: settings?.brandStory?.image || '/images/brand-story.png',
      heading: settings?.brandStory?.heading || 'Crafting Timeless Elegance',
      paragraph1: settings?.brandStory?.paragraph1 || 'Handcrafted jewellery inspired by tradition, designed for today.',
      paragraph2: settings?.brandStory?.paragraph2 || 'Our master artisans blend traditional Indian jewelry-making techniques with contemporary aesthetics, creating pieces that transcend generations.',
      features: settings?.brandStory?.features || [
        { icon: 'Gem', title: 'Handcrafted Excellence', description: 'Every piece meticulously crafted by master artisans' },
        { icon: 'Award', title: 'Heritage Design', description: 'Traditional craftsmanship meets modern elegance' },
      ],
      ctaText: settings?.brandStory?.ctaText || 'Discover Our Story',
      ctaLink: settings?.brandStory?.ctaLink || '/about',
    };

    // Cache for 10 minutes
    setPublicCacheHeaders(req, res, 600);

    res.status(200).json({
      success: true,
      data: brandStory,
    });
  } catch (error) {
    sendError(res, error, 'Error fetching brand story content');
  }
};

// @desc    Update brand story content
// @route   POST /api/cms/brand-story
// @access  Private/Admin
exports.updateBrandStory = async (req, res) => {
  try {
    const { image, heading, paragraph1, paragraph2, features, ctaText, ctaLink } = req.body;

    let settings = await Settings.findOne();
    
    if (!settings) {
      settings = new Settings({});
    }

    settings.brandStory = {
      image: image || '/images/brand-story.png',
      heading: heading || 'Crafting Timeless Elegance',
      paragraph1: paragraph1 || '',
      paragraph2: paragraph2 || '',
      features: features || [
        { icon: 'Gem', title: 'Handcrafted Excellence', description: 'Every piece meticulously crafted by master artisans' },
        { icon: 'Award', title: 'Heritage Design', description: 'Traditional craftsmanship meets modern elegance' },
      ],
      ctaText: ctaText || 'Discover Our Story',
      ctaLink: ctaLink || '/about',
    };

    await settings.save();

    res.status(200).json({
      success: true,
      message: 'Brand story updated successfully',
      data: settings.brandStory,
    });
  } catch (error) {
    sendError(res, error, 'Error updating brand story content');
  }
};

