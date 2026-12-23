const WhyChooseUs = require('../models/WhyChooseUs');
const { sendError } = require('../utils/sendError');
const { setPublicCacheHeaders } = require('../middleware/cache.middleware');

// Get all features
exports.getAll = async (req, res) => {
  try {
    const features = await WhyChooseUs.find({ isActive: true }).sort({ order: 1 }).lean();
    setPublicCacheHeaders(req, res, 300);
    res.json({
      success: true,
      data: features,
    });
  } catch (error) {
    sendError(res, error, 'Failed to fetch features');
  }
};

// Get all features (admin - including inactive)
exports.getAllAdmin = async (req, res) => {
  try {
    const features = await WhyChooseUs.find().sort({ order: 1 });
    res.json({
      success: true,
      data: features,
    });
  } catch (error) {
    sendError(res, error, 'Failed to fetch features');
  }
};

// Create feature
exports.create = async (req, res) => {
  try {
    const { title, description, icon, order } = req.body;

    const feature = new WhyChooseUs({
      title,
      description,
      icon: icon || 'award',
      order: order || 0,
    });

    await feature.save();

    res.status(201).json({
      success: true,
      message: 'Feature created successfully',
      data: feature,
    });
  } catch (error) {
    sendError(res, error, 'Failed to create feature');
  }
};

// Update feature
exports.update = async (req, res) => {
  try {
    const { id } = req.params;
    const { title, description, icon, order, isActive } = req.body;

    const feature = await WhyChooseUs.findByIdAndUpdate(
      id,
      { title, description, icon, order, isActive },
      { returnDocument: 'after', runValidators: true }
    );

    if (!feature) {
      return res.status(404).json({
        success: false,
        message: 'Feature not found',
      });
    }

    res.json({
      success: true,
      message: 'Feature updated successfully',
      data: feature,
    });
  } catch (error) {
    sendError(res, error, 'Failed to update feature');
  }
};

// Delete feature
exports.deleteFeature = async (req, res) => {
  try {
    const { id } = req.params;

    const feature = await WhyChooseUs.findByIdAndDelete(id);

    if (!feature) {
      return res.status(404).json({
        success: false,
        message: 'Feature not found',
      });
    }

    res.json({
      success: true,
      message: 'Feature deleted successfully',
    });
  } catch (error) {
    sendError(res, error, 'Failed to delete feature');
  }
};

// Apply template
exports.applyTemplate = async (req, res) => {
  try {
    const { template } = req.body;

    let features = [];

    switch (template) {
      case 'trust':
        features = [
          { title: 'Premium Quality', description: 'Finest materials with strict quality control', icon: 'shield', order: 2 },
          { title: 'Lifetime Warranty', description: 'Complete coverage on manufacturing defects', icon: 'award', order: 3 },
        ];
        break;

      case 'service':
        features = [
          { title: 'Expert Consultation', description: 'Personalized guidance from jewelry experts', icon: 'heart', order: 2 },
          { title: '24/7 Support', description: 'Always here to help with any questions', icon: 'sparkles', order: 3 },
          { title: 'Gift Wrapping', description: 'Complimentary premium gift packaging', icon: 'gift', order: 4 },
        ];
        break;

      case 'value':
        features = [
          { title: 'Best Prices', description: 'Competitive pricing with best value guarantee', icon: 'diamond', order: 1 },
          { title: 'Unique Designs', description: 'Exclusive designs you won\'t find elsewhere', icon: 'sparkles', order: 2 },
          { title: 'Master Artisans', description: 'Handcrafted by experienced craftsmen', icon: 'hammer', order: 3 },
        ];
        break;

      default:
        return res.status(400).json({
          success: false,
          message: 'Invalid template',
        });
    }

    // Only now that the template is known: replace the existing features with it
    await WhyChooseUs.deleteMany({});
    await WhyChooseUs.insertMany(features);

    const savedFeatures = await WhyChooseUs.find().sort({ order: 1 });

    res.json({
      success: true,
      message: 'Template applied successfully',
      data: savedFeatures,
    });
  } catch (error) {
    sendError(res, error, 'Failed to apply template');
  }
};
