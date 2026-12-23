const cloudinary = require('../config/cloudinary');
const multer = require('multer');
const streamifier = require('streamifier');
const logger = require('../utils/logger');

/**
 * Raster image types the shop accepts. SVG is refused: it can carry script and would be served
 * from the shop's CDN. The client's mimetype is only a first filter; detectImageType checks the bytes.
 */
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

/** Cloudinary folders the admin panel uploads into; anything else is refused. */
const ALLOWED_FOLDERS = new Set([
  'vasukriti-jewels',
  'products',
  'categories',
  'hero',
  'brand-story',
  'cms',
  'static',
]);
const DEFAULT_FOLDER = 'vasukriti-jewels';

/**
 * Identifies an image from its first bytes (magic numbers).
 * @param {Buffer} buffer
 * @returns {string|null} the image MIME type, or null when the bytes are not an allowed image
 */
const detectImageType = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  const ascii = buffer.subarray(0, 12).toString('latin1');
  if (ascii.startsWith('GIF87a') || ascii.startsWith('GIF89a')) return 'image/gif';
  if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP') return 'image/webp';
  if (ascii.slice(4, 8) === 'ftyp' && ['avif', 'avis'].includes(ascii.slice(8, 12))) return 'image/avif';
  return null;
};

const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

/** The upload folder from the request body, or null when it is not on the allow-list. */
const resolveFolder = (folder) => {
  if (folder === undefined || folder === '') return DEFAULT_FOLDER;
  return typeof folder === 'string' && ALLOWED_FOLDERS.has(folder) ? folder : null;
};

// Configure multer for memory storage
const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
    files: 10,
  },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(badRequest('Only JPEG, PNG, WebP, GIF or AVIF images are allowed'), false);
    }
  },
});

/** Checks every uploaded file's bytes really are an allowed image. Returns an error message or null. */
const rejectNonImages = (files) => {
  for (const file of files) {
    if (!detectImageType(file.buffer)) {
      return `${file.originalname || 'File'} is not a valid JPEG, PNG, WebP, GIF or AVIF image`;
    }
  }
  return null;
};

const uploadBuffer = (buffer, folder) =>
  new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      { folder, resource_type: 'image' },
      (error, result) => {
        if (error) return reject(error);
        return resolve({
          url: result.secure_url,
          publicId: result.public_id,
          width: result.width,
          height: result.height,
          format: result.format,
        });
      }
    );
    streamifier.createReadStream(buffer).pipe(uploadStream);
  });

/**
 * Upload single image to Cloudinary
 * @route POST /api/upload/image
 * @access Private/Admin
 */
exports.uploadImage = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No file uploaded. Please select an image file.',
      });
    }

    const folder = resolveFolder(req.body?.folder);
    if (!folder) {
      return res.status(400).json({ success: false, message: 'Invalid upload folder' });
    }
    const invalid = rejectNonImages([req.file]);
    if (invalid) {
      return res.status(400).json({ success: false, message: invalid });
    }

    const data = await uploadBuffer(req.file.buffer, folder);
    res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error(`Cloudinary upload error: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Failed to upload image',
    });
  }
};

/**
 * Upload multiple images to Cloudinary
 * @route POST /api/upload/images
 * @access Private/Admin
 */
exports.uploadImages = async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No files uploaded',
      });
    }

    const folder = resolveFolder(req.body?.folder);
    if (!folder) {
      return res.status(400).json({ success: false, message: 'Invalid upload folder' });
    }
    const invalid = rejectNonImages(req.files);
    if (invalid) {
      return res.status(400).json({ success: false, message: invalid });
    }

    const results = await Promise.all(req.files.map((file) => uploadBuffer(file.buffer, folder)));

    res.status(200).json({
      success: true,
      data: results,
    });
  } catch (error) {
    logger.error(`Cloudinary upload error: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Failed to upload images',
    });
  }
};

/**
 * Delete image from Cloudinary
 * @route DELETE /api/upload/image/:publicId
 * @access Private
 */
exports.deleteImage = async (req, res) => {
  try {
    // The route's wildcard gives the path segments: 'products/abc' arrives as ['products', 'abc']
    const segments = [req.params.publicId].flat().filter(Boolean);
    const publicId = segments.join('/');

    // Only images the shop uploaded: their id starts with one of its upload folders
    if (segments.length < 2 || !ALLOWED_FOLDERS.has(segments[0])) {
      return res.status(400).json({
        success: false,
        message: 'Not an image from the shop\'s upload folders',
      });
    }

    // Delete from Cloudinary
    const result = await cloudinary.uploader.destroy(publicId);

    if (result.result === 'ok') {
      res.status(200).json({
        success: true,
        message: 'Image deleted successfully',
      });
    } else {
      res.status(400).json({
        success: false,
        message: 'Failed to delete image',
      });
    }
  } catch (error) {
    logger.error(`Cloudinary delete error: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Failed to delete image',
    });
  }
};

// Export multer middleware
exports.uploadMiddleware = upload;
exports.detectImageType = detectImageType;
