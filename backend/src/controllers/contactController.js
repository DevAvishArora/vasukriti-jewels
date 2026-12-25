const Contact = require('../models/Contact');
const { escapeRegex, parsePagination } = require('../utils/queryHelpers');
const { sendError } = require('../utils/sendError');
const logger = require('../utils/logger');

// @desc    Submit contact form
// @route   POST /api/contact
// @access  Public
exports.submitContactForm = async (req, res) => {
  try {
    const { name, email, phone, subject, message } = req.body;

    // Create contact inquiry
    const contact = await Contact.create({
      name,
      email,
      phone,
      subject,
      message,
    });

    // Note: Email notifications can be added later with Nodemailer

    res.status(201).json({
      success: true,
      message: 'Your message has been received. We will get back to you soon.',
      data: {
        id: contact._id,
        name: contact.name,
        email: contact.email,
        subject: contact.subject,
      },
    });
  } catch (error) {
    // Only a validation problem is the sender's to fix; anything else is ours, and its message
    // (and the message the sender typed) stays out of the response and the log
    if (error.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: error.message });
    }
    logger.error(`Contact form submission failed: ${error.name}`);
    res.status(500).json({ success: false, message: 'Your message could not be sent. Please try again later.' });
  }
};

// @desc    Get all contact inquiries (Admin)
// @route   GET /api/contact
// @access  Private/Admin
exports.getAllContacts = async (req, res) => {
  try {
    const { status, search } = req.query;
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 20 });

    const query = {};
    
    if (status) {
      query.status = status;
    }

    const pattern = escapeRegex(search);
    if (pattern) {
      query.$or = [
        { name: { $regex: pattern, $options: 'i' } },
        { email: { $regex: pattern, $options: 'i' } },
        { subject: { $regex: pattern, $options: 'i' } },
      ];
    }

    const contacts = await Contact.find(query)
      .populate('respondedBy', 'fullName email')
      .sort({ createdAt: -1 })
      .limit(limit)
      .skip(skip);

    const total = await Contact.countDocuments(query);

    res.json({
      success: true,
      data: contacts,
      pagination: {
        page: page,
        limit: limit,
        total,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    sendError(res, error, 'Failed to fetch contacts');
  }
};

// @desc    Get single contact inquiry (Admin)
// @route   GET /api/contact/:id
// @access  Private/Admin
exports.getContactById = async (req, res) => {
  try {
    const contact = await Contact.findById(req.params.id)
      .populate('respondedBy', 'fullName email');

    if (!contact) {
      return res.status(404).json({
        success: false,
        message: 'Contact inquiry not found',
      });
    }

    res.json({
      success: true,
      data: contact,
    });
  } catch (error) {
    sendError(res, error, 'Failed to fetch contact inquiry');
  }
};

// @desc    Update contact status (Admin)
// @route   PATCH /api/contact/:id/status
// @access  Private/Admin
exports.updateContactStatus = async (req, res) => {
  try {
    const { status, notes } = req.body;

    const contact = await Contact.findById(req.params.id);

    if (!contact) {
      return res.status(404).json({
        success: false,
        message: 'Contact inquiry not found',
      });
    }

    contact.status = status;
    if (notes) {
      contact.notes = notes;
    }

    if (status === 'resolved' && !contact.respondedBy) {
      contact.respondedBy = req.user._id;
      contact.respondedAt = Date.now();
    }

    await contact.save();

    res.json({
      success: true,
      message: 'Contact status updated successfully',
      data: contact,
    });
  } catch (error) {
    console.error('Update contact status error:', error);
    res.status(400).json({
      success: false,
      message: 'Failed to update contact status',
    });
  }
};

// @desc    Delete contact inquiry (Admin)
// @route   DELETE /api/contact/:id
// @access  Private/Admin
exports.deleteContact = async (req, res) => {
  try {
    const contact = await Contact.findById(req.params.id);

    if (!contact) {
      return res.status(404).json({
        success: false,
        message: 'Contact inquiry not found',
      });
    }

    await contact.deleteOne();

    res.json({
      success: true,
      message: 'Contact inquiry deleted successfully',
    });
  } catch (error) {
    sendError(res, error, 'Failed to delete contact inquiry');
  }
};

// @desc    Get contact statistics (Admin)
// @route   GET /api/contact/stats
// @access  Private/Admin
exports.getContactStats = async (req, res) => {
  try {
    const totalContacts = await Contact.countDocuments();
    const newContacts = await Contact.countDocuments({ status: 'new' });
    const inProgress = await Contact.countDocuments({ status: 'in-progress' });
    const resolved = await Contact.countDocuments({ status: 'resolved' });

    // Get contacts from last 30 days
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const recentContacts = await Contact.countDocuments({
      createdAt: { $gte: thirtyDaysAgo },
    });

    res.json({
      success: true,
      data: {
        total: totalContacts,
        new: newContacts,
        inProgress,
        resolved,
        recentContacts,
      },
    });
  } catch (error) {
    sendError(res, error, 'Failed to fetch contact statistics');
  }
};
