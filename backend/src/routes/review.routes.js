const express = require('express');
const router = express.Router();
const {
  getAllReviews,
  getReviewById,
  createReview,
  updateReviewStatus,
  respondToReview,
  deleteReview,
  getProductReviews,
  getReviewStats,
  markHelpful,
} = require('../controllers/reviewController');
const { body, param } = require('express-validator');
const { protect, admin } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');
const { reviewLimiter } = require('../middleware/rateLimit.middleware');

const validateReviewId = [param('id').isMongoId().withMessage('Invalid review ID'), validate];

// Public routes
router.get(
  '/product/:productId',
  param('productId').isMongoId().withMessage('Invalid product ID'),
  validate,
  getProductReviews
);

// Customer routes
router.use(protect);
router.post(
  '/',
  reviewLimiter,
  [
    body('product').isMongoId().withMessage('Invalid product ID'),
    body('rating').isInt({ min: 1, max: 5 }).withMessage('Rating must be between 1 and 5').toInt(),
  ],
  validate,
  createReview
);
router.post('/:id/helpful', validateReviewId, markHelpful);

// Admin routes
router.get('/stats', admin, getReviewStats);
router.get('/', admin, getAllReviews);
router.get('/:id', admin, validateReviewId, getReviewById);
router.patch('/:id/status', admin, validateReviewId, updateReviewStatus);
router.patch('/:id/respond', admin, validateReviewId, respondToReview);
router.delete('/:id', admin, validateReviewId, deleteReview);

module.exports = router;
