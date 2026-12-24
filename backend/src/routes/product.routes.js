const express = require('express');
const { body, param, query } = require('express-validator');
const {
  getProducts,
  getProduct,
  getCurrentProducts,
  createProduct,
  updateProduct,
  deleteProduct,
  getFeaturedProducts,
  getNewArrivals,
  getBestSellers,
  updateStock,
  searchProducts,
  bulkUploadProducts,
  cleanupDeletedProducts,
} = require('../controllers/productController');
const { protect, admin, optionalAuth } = require('../middleware/auth.middleware');
const { cache } = require('../middleware/cache.middleware');
const { validate } = require('../middleware/validate.middleware');

const router = express.Router();

// Validation middleware
const validateProduct = [
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Product name is required')
    .isLength({ min: 3, max: 200 })
    .withMessage('Product name must be between 3 and 200 characters'),
  body('description')
    .trim()
    .notEmpty()
    .withMessage('Description is required')
    .isLength({ min: 10 })
    .withMessage('Description must be at least 10 characters'),
  body('price')
    .notEmpty()
    .withMessage('Price is required')
    .isFloat({ min: 0 })
    .withMessage('Price must be a positive number'),
  body('category')
    .notEmpty()
    .withMessage('Category is required')
    .isMongoId()
    .withMessage('Invalid category ID'),
  // The admin form sends free-text `materials` (the schema field), not `material`
  body('materials').optional({ values: 'falsy' }).isString().withMessage('Materials must be text'),
  body('stock')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Stock must be a non-negative integer'),
  body('stockQuantity')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Stock quantity must be a non-negative integer'),
  body('sku')
    .trim()
    .notEmpty()
    .withMessage('SKU is required'),
  body('images').optional().isArray().withMessage('Images must be a list'),
];

const validateProductUpdate = [
  body('name')
    .optional()
    .trim()
    .isLength({ min: 3, max: 200 })
    .withMessage('Product name must be between 3 and 200 characters'),
  body('description')
    .optional()
    .trim()
    .isLength({ min: 10 })
    .withMessage('Description must be at least 10 characters'),
  body('price')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('Price must be a positive number'),
  body('category')
    .optional()
    .isMongoId()
    .withMessage('Invalid category ID'),
  body('stock')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Stock must be a non-negative integer'),
];

const validateProductId = [param('id').isMongoId().withMessage('Invalid product ID')];

const validateStock = [
  body('stockQuantity')
    .notEmpty()
    .withMessage('Stock quantity is required')
    .isInt({ min: 0 })
    .withMessage('Stock quantity must be a non-negative integer'),
];

// Public routes (with caching). optionalAuth lets admins add ?includeInactive=true;
// requests with an Authorization header bypass the shared cache.
router.get('/', optionalAuth, cache(120), getProducts); // Cache for 2 minutes
router.get('/search/autocomplete', searchProducts); // Must be before /:slug
router.get('/bag/current', getCurrentProducts); // A bag's current prices and stock, never cached (two segments: no slug can match)
router.get('/featured', cache(300), getFeaturedProducts); // Cache for 5 minutes
router.get('/new-arrivals', cache(300), getNewArrivals); // Cache for 5 minutes
router.get('/best-sellers', cache(300), getBestSellers); // Cache for 5 minutes

// Protected admin routes
router.post('/', protect, admin, validateProduct, validate, createProduct);
router.post('/bulk-upload', protect, admin, bulkUploadProducts);
router.post('/cleanup-deleted', protect, admin, cleanupDeletedProducts);
router.put('/:id', protect, admin, validateProductId, validateProductUpdate, validate, updateProduct);
router.delete('/:id', protect, admin, validateProductId, validate, deleteProduct);
router.patch('/:id/stock', protect, admin, validateProductId, validateStock, validate, updateStock);

// Get single product (must be last to avoid matching specific routes).
// Inactive products answer 404 unless the caller is an admin-panel user.
router.get('/:slug', optionalAuth, cache(300), getProduct); // Cache for 5 minutes

module.exports = router;
