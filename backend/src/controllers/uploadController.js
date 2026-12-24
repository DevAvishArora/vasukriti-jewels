const http = require('node:http');
const https = require('node:https');
const cloudinary = require('../config/cloudinary');
const multer = require('multer');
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

/** The largest image the API takes. The admin panel shrinks photos well below this before sending. */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const TOO_LARGE_MESSAGE = `Each image must be ${MAX_IMAGE_BYTES / (1024 * 1024)} MB or smaller`;

/** How long one image may take to reach Cloudinary before the upload is abandoned. */
const UPLOAD_TIMEOUT_MS = 60_000;

/** Bytes needed to recognise every allowed type from its magic number. */
const SNIFF_BYTES = 12;

const STORE_FAILED = 'The image could not be stored. Please try again.';

/**
 * Identifies an image from its first bytes (magic numbers).
 * @param {Buffer} buffer
 * @returns {string|null} the image MIME type, or null when the bytes are not an allowed image
 */
const detectImageType = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < SNIFF_BYTES) return null;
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

const httpError = (status, message) => Object.assign(new Error(message), { status });

/** The upload folder from the request body, or null when it is not on the allow-list. */
const resolveFolder = (folder) => {
  if (folder === undefined || folder === '') return DEFAULT_FOLDER;
  return typeof folder === 'string' && ALLOWED_FOLDERS.has(folder) ? folder : null;
};

const notAnImage = (file) =>
  httpError(400, `${file.originalname || 'File'} is not a valid JPEG, PNG, WebP, GIF or AVIF image`);

/** Deletes an image Cloudinary already stored, without letting a failure escape. */
const destroyQuietly = async (publicId) => {
  if (!publicId) return;
  try {
    await cloudinary.uploader.destroy(publicId);
  } catch (error) {
    logger.warn(`Could not remove abandoned upload ${publicId}: ${error.message}`);
  }
};

/**
 * A connection pool of its own for one upload, so a failed upload can close its request at once
 * (agent.destroy()) instead of leaving it open until Cloudinary's timeout. Cloudinary's client
 * picks http or https from the configured upload prefix; the agent must match it.
 */
const agentForUpload = () => {
  const prefix = String(cloudinary.config().upload_prefix || 'https://api.cloudinary.com');
  const transport = prefix.startsWith('http:') ? http : https;
  return new transport.Agent({ keepAlive: false, maxSockets: 1 });
};

/**
 * A multer storage engine that streams each file straight to Cloudinary instead of holding it in
 * memory: the server keeps only the first few bytes (to check they really are an image) and the
 * chunk in flight, so several large photos at once cannot run a small instance out of memory.
 *
 * Every way out calls back exactly once: bytes that are not an image (400), a file over the size
 * limit (413), a Cloudinary error (502), a Cloudinary that does not answer within
 * UPLOAD_TIMEOUT_MS (504) or a client that goes away mid-file. On each failure the upload stream
 * is destroyed, its HTTP request closed (the per-upload agent) and the rest of the file drained,
 * and an image Cloudinary stored for a request that then failed is removed again.
 *
 * Cloudinary's client also creates a promise for every upload, which nothing can await when it
 * streams; a failed upload would reject it unhandled (its promise library reports that to the
 * process, which shut the API down). `disable_promises` turns it off: errors arrive only through
 * the callback.
 *
 * The folder is read from the fields sent before the file, so the admin panel sends `folder`
 * first. A folder that arrives after the file is checked by the controller (checkLateFolder).
 */
const cloudinaryStreamStorage = {
  _handleFile(req, file, cb) {
    const stream = file.stream;
    const folder = resolveFolder(req.body?.folder) ?? DEFAULT_FOLDER;
    let settled = false;
    let head = Buffer.alloc(0);
    let upload = null;
    let agent = null;
    let timer = null;

    function finish(error, info) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stream.removeListener('data', onData);
      stream.removeListener('end', onEnd);
      stream.removeListener('limit', onLimit);
      stream.removeListener('error', onStreamError);
      stream.removeListener('close', onStreamClose);
      if (error) {
        stream.unpipe();
        if (upload && !upload.destroyed) upload.destroy();
        // Close Cloudinary's request now rather than at its timeout
        agent?.destroy();
        // Let the rest of the file flow past instead of piling up
        if (!stream.destroyed) stream.resume();
      } else {
        agent?.destroy();
      }
      cb(error, info);
    }

    function onStreamError() {
      finish(httpError(400, 'The upload was interrupted. Please try again.'));
    }

    function onStreamClose() {
      // The client went away before the file was complete
      if (!stream.readableEnded) finish(httpError(400, 'The upload was interrupted. Please try again.'));
    }

    function onLimit() {
      finish(httpError(413, TOO_LARGE_MESSAGE));
    }

    function startUpload() {
      if (!detectImageType(head)) {
        finish(notAnImage(file));
        return false;
      }
      try {
        agent = agentForUpload();
        upload = cloudinary.uploader.upload_stream(
          { folder, resource_type: 'image', timeout: UPLOAD_TIMEOUT_MS, disable_promises: true, agent },
          (error, result) => {
            if (error || !result) {
              logger.error(`Cloudinary upload error: ${error?.message || 'no result'}`);
              finish(httpError(502, STORE_FAILED));
              return;
            }
            const info = {
              url: result.secure_url,
              publicId: result.public_id,
              width: result.width,
              height: result.height,
              format: result.format,
              folder,
            };
            // The request already failed while Cloudinary was storing this one: do not keep it
            if (settled) {
              destroyQuietly(info.publicId);
              return;
            }
            finish(null, info);
          }
        );
      } catch (error) {
        logger.error(`Cloudinary upload error: ${error.message}`);
        finish(httpError(502, STORE_FAILED));
        return false;
      }
      upload.on('error', (error) => {
        logger.error(`Cloudinary upload stream error: ${error.message}`);
        finish(httpError(502, STORE_FAILED));
      });
      timer = setTimeout(() => finish(httpError(504, 'Storing the image took too long. Please try again.')), UPLOAD_TIMEOUT_MS);
      timer.unref?.();
      return true;
    }

    function onData(chunk) {
      if (settled || upload) return;
      head = Buffer.concat([head, chunk]);
      if (head.length < SNIFF_BYTES) return;
      stream.removeListener('data', onData);
      stream.pause();
      if (!startUpload()) return;
      upload.write(head);
      head = null;
      stream.pipe(upload);
    }

    function onEnd() {
      // An empty file, or one shorter than the magic numbers
      if (!upload) finish(notAnImage(file));
    }

    stream.on('limit', onLimit);
    stream.on('error', onStreamError);
    stream.on('close', onStreamClose);
    stream.on('data', onData);
    stream.on('end', onEnd);
  },

  _removeFile(req, file, cb) {
    destroyQuietly(file.publicId).then(() => cb(null));
  },
};

const upload = multer({
  storage: cloudinaryStreamStorage,
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: 10,
    fields: 10,
  },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(httpError(400, 'Only JPEG, PNG, WebP, GIF or AVIF images are allowed'), false);
      return;
    }
    // A folder sent before the file is checked before anything is stored
    if (req.body?.folder !== undefined && !resolveFolder(req.body.folder)) {
      cb(httpError(400, 'Invalid upload folder'), false);
      return;
    }
    cb(null, true);
  },
});

/** Plain-language messages for multer's own errors (its defaults are terse). */
const MULTER_MESSAGES = {
  LIMIT_FILE_SIZE: TOO_LARGE_MESSAGE,
  LIMIT_FILE_COUNT: 'Up to 10 images can be uploaded at once',
  LIMIT_FIELD_COUNT: 'Too many form fields',
  LIMIT_UNEXPECTED_FILE: 'Unexpected file field',
};

/**
 * Runs a multer handler and passes its failures on with the right status (400, 413, 502, 504),
 * so a bad, oversized or unstorable file is an ordinary JSON error response.
 */
const withUpload = (handler) => (req, res, next) => {
  handler(req, res, (error) => {
    if (!error) return next();
    if (error.name === 'MulterError') {
      error.status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      error.message = MULTER_MESSAGES[error.code] || error.message;
    }
    return next(error);
  });
};

/**
 * Checks a folder sent after the file (the engine only sees fields sent before it). An invalid one
 * removes what was stored and refuses the request; a valid one is kept where the engine stored it.
 */
const checkLateFolder = async (req, files) => {
  if (resolveFolder(req.body?.folder)) return true;
  await Promise.all(files.map((file) => destroyQuietly(file.publicId)));
  return false;
};

const describeUpload = (file) => ({
  url: file.url,
  publicId: file.publicId,
  width: file.width,
  height: file.height,
  format: file.format,
});

/**
 * Upload single image to Cloudinary
 * @route POST /api/upload/image
 * @access Private/Admin
 */
exports.uploadImage = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No file uploaded. Please select an image file.',
      });
    }
    if (!(await checkLateFolder(req, [req.file]))) {
      return res.status(400).json({ success: false, message: 'Invalid upload folder' });
    }
    return res.status(200).json({ success: true, data: describeUpload(req.file) });
  } catch (error) {
    return next(error);
  }
};

/**
 * Upload multiple images to Cloudinary
 * @route POST /api/upload/images
 * @access Private/Admin
 */
exports.uploadImages = async (req, res, next) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No files uploaded',
      });
    }
    if (!(await checkLateFolder(req, req.files))) {
      return res.status(400).json({ success: false, message: 'Invalid upload folder' });
    }
    return res.status(200).json({ success: true, data: req.files.map(describeUpload) });
  } catch (error) {
    return next(error);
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

// Multer middleware for the routes, answering its failures as JSON errors
exports.uploadMiddleware = {
  single: (field) => withUpload(upload.single(field)),
  array: (field, max) => withUpload(upload.array(field, max)),
};
exports.detectImageType = detectImageType;
exports.MAX_IMAGE_BYTES = MAX_IMAGE_BYTES;
