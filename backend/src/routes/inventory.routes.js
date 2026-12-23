const express = require('express');
const router = express.Router();
const {
  getInventoryOverview,
  updateStock,
  bulkStockUpdate,
  getStockHistory,
  getLowStockAlerts,
  exportInventory,
} = require('../controllers/inventoryController');
const { body, param } = require('express-validator');
const { protect, admin } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');

const wholeStock = (chain) =>
  chain.isInt({ min: 0 }).withMessage('Stock must be a whole number of 0 or more').toInt();

// Every line is checked before any is applied, so a bad line never leaves a half-done update
const validateBulkUpdate = [
  body('updates').isArray({ min: 1, max: 500 }).withMessage('Updates must be a list of 1 to 500 lines'),
  body('updates.*.productId').isMongoId().withMessage('Invalid product ID'),
  wholeStock(body('updates.*.stock')),
];

const validateStockUpdate = [
  param('id').isMongoId().withMessage('Invalid product ID'),
  wholeStock(body('stock')),
  body('reason').optional({ values: 'null' }).isString().withMessage('Reason must be text'),
];

// All routes require authentication and admin role
router.use(protect);
router.use(admin);

// Inventory routes
router.get('/', getInventoryOverview);
router.get('/alerts', getLowStockAlerts);
router.get('/export', exportInventory);
router.get('/:id/history', param('id').isMongoId().withMessage('Invalid product ID'), validate, getStockHistory);
router.put('/:id/stock', validateStockUpdate, validate, updateStock);
router.put('/bulk-update', validateBulkUpdate, validate, bulkStockUpdate);

module.exports = router;
