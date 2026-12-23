const express = require('express');
const router = express.Router();
const { protect, admin } = require('../middleware/auth.middleware');
const {
  uploadImage,
  uploadImages,
  deleteImage,
  uploadMiddleware,
} = require('../controllers/uploadController');

// @route   POST /api/upload/image
// @desc    Upload single image
// @access  Private/Admin (checked before the file is read)
router.post('/image', protect, admin, uploadMiddleware.single('image'), uploadImage);

// @route   POST /api/upload/images
// @desc    Upload multiple images
// @access  Private/Admin (checked before the files are read)
router.post('/images', protect, admin, uploadMiddleware.array('images', 10), uploadImages);

// @route   DELETE /api/upload/image/<folder>/<name>
// @desc    Delete image from Cloudinary, by the publicId an upload returned (it includes the folder)
// @access  Private/Admin
router.delete('/image/*publicId', protect, admin, deleteImage);

module.exports = router;
