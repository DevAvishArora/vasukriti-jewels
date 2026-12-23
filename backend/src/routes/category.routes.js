const express = require('express');
const { body, param } = require('express-validator');
const {
  getCategories,
  getCategoryTree,
  getCategory,
  createCategory,
  updateCategory,
  deleteCategory,
} = require('../controllers/categoryController');
const { protect, admin, optionalAuth } = require('../middleware/auth.middleware');
const { cache } = require('../middleware/cache.middleware');
const { validate } = require('../middleware/validate.middleware');

const validateCategoryId = [param('id').isMongoId().withMessage('Invalid category ID')];

const router = express.Router();

// Validation middleware
const validateCategory = [
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Category name is required')
    .isLength({ min: 2, max: 100 })
    .withMessage('Category name must be between 2 and 100 characters'),
  body('description')
    .optional()
    .trim()
    .isLength({ max: 500 })
    .withMessage('Description must not exceed 500 characters'),
  body('parentCategory')
    .optional({ values: 'falsy' })
    .isMongoId()
    .withMessage('Invalid parent category ID'),
];

const validateCategoryUpdate = [
  body('name')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Category name must be between 2 and 100 characters'),
  body('description')
    .optional()
    .trim()
    .isLength({ max: 500 })
    .withMessage('Description must not exceed 500 characters'),
  body('parentCategory')
    .optional({ values: 'falsy' })
    .isMongoId()
    .withMessage('Invalid parent category ID'),
];

// Public routes (cached for 10 minutes). optionalAuth lets admins add ?includeInactive=true;
// requests with an Authorization header bypass the shared cache.
router.get('/', optionalAuth, cache(600), getCategories);
router.get('/tree', cache(600), getCategoryTree);
router.get('/:slug', optionalAuth, cache(300), getCategory);

// Protected admin routes
router.post('/', protect, admin, validateCategory, validate, createCategory);
router.put('/:id', protect, admin, validateCategoryId, validateCategoryUpdate, validate, updateCategory);
router.delete('/:id', protect, admin, validateCategoryId, validate, deleteCategory);

module.exports = router;
