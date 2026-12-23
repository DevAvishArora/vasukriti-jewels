const HeroSection = require('../models/HeroSection');
const StaticContent = require('../models/StaticContent');
const FAQ = require('../models/FAQ');
const { parsePagination } = require('../utils/queryHelpers');
const { sendError } = require('../utils/sendError');
const { isPanelUser } = require('../middleware/auth.middleware');
const { pickFields } = require('../utils/bodyFields');

// The fields an admin form may set. Ids, timestamps, the version counter and view counts are the
// server's; anything else a form sends back (it posts the whole document it loaded) is ignored.
const HERO_FIELDS = Object.freeze([
  'title', 'subtitle', 'description', 'images', 'cta', 'secondaryCta', 'design',
  'isActive', 'isDraft', 'scheduledPublish', 'order',
]);
const STATIC_CONTENT_FIELDS = Object.freeze([
  'title', 'subtitle', 'content', 'richContent', 'images', 'items', 'design', 'isActive', 'isDraft',
]);
const FAQ_FIELDS = Object.freeze(['question', 'answer', 'category', 'order', 'isActive', 'isDraft', 'tags']);

/** Drafts are shown only to an admin-panel user who asks for them with ?preview=true. */
const wantsDrafts = (req) => req.query.preview === 'true' && isPanelUser(req.user);

// ==================== HERO SECTION ====================

// Get active hero sections
exports.getActiveHeroSections = async (req, res) => {
  try {
    const query = wantsDrafts(req)
      ? { isDraft: true }
      : { isActive: true, isDraft: false };

    const heroSections = await HeroSection.find(query).sort({ order: 1 });

    res.status(200).json({
      success: true,
      data: heroSections,
    });
  } catch (error) {
    sendError(res, error, 'Failed to fetch hero sections');
  }
};

// Get all hero sections (Admin)
exports.getAllHeroSections = async (req, res) => {
  try {
    const heroSections = await HeroSection.find().sort({ order: 1, createdAt: -1 });

    res.status(200).json({
      success: true,
      data: heroSections,
    });
  } catch (error) {
    sendError(res, error, 'Failed to fetch hero sections');
  }
};

// Get hero section by ID (Admin)
exports.getHeroSectionById = async (req, res) => {
  try {
    const heroSection = await HeroSection.findById(req.params.id);

    if (!heroSection) {
      return res.status(404).json({
        success: false,
        message: 'Hero section not found',
      });
    }

    res.status(200).json({
      success: true,
      data: heroSection,
    });
  } catch (error) {
    sendError(res, error, 'Failed to fetch hero section');
  }
};

// Create hero section (Admin)
exports.createHeroSection = async (req, res) => {
  try {
    const heroSection = await HeroSection.create(pickFields(req.body, HERO_FIELDS));

    res.status(201).json({
      success: true,
      message: 'Hero section created successfully',
      data: heroSection,
    });
  } catch (error) {
    sendError(res, error, 'Failed to create hero section');
  }
};

// Update hero section (Admin)
exports.updateHeroSection = async (req, res) => {
  try {
    const heroSection = await HeroSection.findByIdAndUpdate(
      req.params.id,
      { $set: pickFields(req.body, HERO_FIELDS), $inc: { version: 1 } },
      { returnDocument: 'after', runValidators: true }
    );

    if (!heroSection) {
      return res.status(404).json({
        success: false,
        message: 'Hero section not found',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Hero section updated successfully',
      data: heroSection,
    });
  } catch (error) {
    sendError(res, error, 'Failed to update hero section');
  }
};

// Delete hero section (Admin)
exports.deleteHeroSection = async (req, res) => {
  try {
    const heroSection = await HeroSection.findByIdAndDelete(req.params.id);

    if (!heroSection) {
      return res.status(404).json({
        success: false,
        message: 'Hero section not found',
      });
    }

    // Delete images from Cloudinary
    // TODO: Implement cloudinary deletion if needed
    // if (heroSection.images && heroSection.images.length > 0) {
    //   for (const image of heroSection.images) {
    //     if (image.publicId) {
    //       await deleteFromCloudinary(image.publicId);
    //     }
    //   }
    // }

    res.status(200).json({
      success: true,
      message: 'Hero section deleted successfully',
    });
  } catch (error) {
    sendError(res, error, 'Failed to delete hero section');
  }
};

// Publish hero section (Admin)
exports.publishHeroSection = async (req, res) => {
  try {
    const heroSection = await HeroSection.findByIdAndUpdate(
      req.params.id,
      { isActive: true, isDraft: false },
      { returnDocument: 'after' }
    );

    if (!heroSection) {
      return res.status(404).json({
        success: false,
        message: 'Hero section not found',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Hero section published successfully',
      data: heroSection,
    });
  } catch (error) {
    sendError(res, error, 'Failed to publish hero section');
  }
};

// ==================== STATIC CONTENT ====================

// Get static content by key
exports.getStaticContentByKey = async (req, res) => {
  try {
    const { key } = req.params;
    
    const query = wantsDrafts(req)
      ? { sectionKey: key, isDraft: true }
      : { sectionKey: key, isActive: true, isDraft: false };

    const content = await StaticContent.findOne(query);

    res.status(200).json({
      success: true,
      data: content,
    });
  } catch (error) {
    sendError(res, error, 'Failed to fetch static content');
  }
};

// Get all static content (Admin)
exports.getAllStaticContent = async (req, res) => {
  try {
    const content = await StaticContent.find().sort({ sectionKey: 1 });

    res.status(200).json({
      success: true,
      data: content,
    });
  } catch (error) {
    sendError(res, error, 'Failed to fetch static content');
  }
};

// Update or create static content (Admin)
exports.upsertStaticContent = async (req, res) => {
  try {
    const { sectionKey } = req.params;

    const content = await StaticContent.findOneAndUpdate(
      { sectionKey },
      // sectionKey is in $set (not only the filter) so the validators check it against the list
      { $set: { ...pickFields(req.body, STATIC_CONTENT_FIELDS), sectionKey }, $inc: { version: 1 } },
      { returnDocument: 'after', upsert: true, runValidators: true }
    );

    res.status(200).json({
      success: true,
      message: 'Static content updated successfully',
      data: content,
    });
  } catch (error) {
    sendError(res, error, 'Failed to update static content');
  }
};

// Publish static content (Admin)
exports.publishStaticContent = async (req, res) => {
  try {
    const { sectionKey } = req.params;

    const content = await StaticContent.findOneAndUpdate(
      { sectionKey },
      { isActive: true, isDraft: false },
      { returnDocument: 'after' }
    );

    if (!content) {
      return res.status(404).json({
        success: false,
        message: 'Static content not found',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Static content published successfully',
      data: content,
    });
  } catch (error) {
    sendError(res, error, 'Failed to publish static content');
  }
};

// ==================== FAQ ====================

// Get active FAQs
exports.getActiveFAQs = async (req, res) => {
  try {
    const { category } = req.query;
    
    const query = wantsDrafts(req)
      ? { isDraft: true }
      : { isActive: true, isDraft: false };

    if (category) {
      query.category = category;
    }

    const faqs = await FAQ.find(query).sort({ order: 1, createdAt: -1 });

    res.status(200).json({
      success: true,
      data: faqs,
    });
  } catch (error) {
    sendError(res, error, 'Failed to fetch FAQs');
  }
};

// Get all FAQs (Admin)
exports.getAllFAQs = async (req, res) => {
  try {
    const { category } = req.query;
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 50 });

    const query = typeof category === 'string' && category ? { category } : {};

    const faqs = await FAQ.find(query)
      .sort({ category: 1, order: 1 })
      .limit(limit)
      .skip(skip);

    const count = await FAQ.countDocuments(query);

    res.status(200).json({
      success: true,
      data: {
        faqs,
        totalPages: Math.ceil(count / limit),
        currentPage: page,
        total: count,
      },
    });
  } catch (error) {
    sendError(res, error, 'Failed to fetch FAQs');
  }
};

// Get FAQ by ID (Admin)
exports.getFAQById = async (req, res) => {
  try {
    const faq = await FAQ.findById(req.params.id);

    if (!faq) {
      return res.status(404).json({
        success: false,
        message: 'FAQ not found',
      });
    }

    res.status(200).json({
      success: true,
      data: faq,
    });
  } catch (error) {
    sendError(res, error, 'Failed to fetch FAQ');
  }
};

// Create FAQ (Admin)
exports.createFAQ = async (req, res) => {
  try {
    const faq = await FAQ.create(pickFields(req.body, FAQ_FIELDS));

    res.status(201).json({
      success: true,
      message: 'FAQ created successfully',
      data: faq,
    });
  } catch (error) {
    sendError(res, error, 'Failed to create FAQ');
  }
};

// Update FAQ (Admin)
exports.updateFAQ = async (req, res) => {
  try {
    const faq = await FAQ.findByIdAndUpdate(
      req.params.id,
      { $set: pickFields(req.body, FAQ_FIELDS) },
      { returnDocument: 'after', runValidators: true }
    );

    if (!faq) {
      return res.status(404).json({
        success: false,
        message: 'FAQ not found',
      });
    }

    res.status(200).json({
      success: true,
      message: 'FAQ updated successfully',
      data: faq,
    });
  } catch (error) {
    sendError(res, error, 'Failed to update FAQ');
  }
};

// Delete FAQ (Admin)
exports.deleteFAQ = async (req, res) => {
  try {
    const faq = await FAQ.findByIdAndDelete(req.params.id);

    if (!faq) {
      return res.status(404).json({
        success: false,
        message: 'FAQ not found',
      });
    }

    res.status(200).json({
      success: true,
      message: 'FAQ deleted successfully',
    });
  } catch (error) {
    sendError(res, error, 'Failed to delete FAQ');
  }
};

// Bulk update FAQ order (Admin)
exports.updateFAQOrder = async (req, res) => {
  try {
    const { faqs } = req.body; // Array of { id, order }

    const updatePromises = faqs.map(({ id, order }) =>
      FAQ.findByIdAndUpdate(id, { order })
    );

    await Promise.all(updatePromises);

    res.status(200).json({
      success: true,
      message: 'FAQ order updated successfully',
    });
  } catch (error) {
    sendError(res, error, 'Failed to update FAQ order');
  }
};

// Publish FAQ (Admin)
exports.publishFAQ = async (req, res) => {
  try {
    const faq = await FAQ.findByIdAndUpdate(
      req.params.id,
      { isActive: true, isDraft: false },
      { returnDocument: 'after' }
    );

    if (!faq) {
      return res.status(404).json({
        success: false,
        message: 'FAQ not found',
      });
    }

    res.status(200).json({
      success: true,
      message: 'FAQ published successfully',
      data: faq,
    });
  } catch (error) {
    sendError(res, error, 'Failed to publish FAQ');
  }
};
