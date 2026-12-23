/**
 * Stubs for the two third-party services the API calls, so no test reaches Cloudinary or Razorpay.
 * Call installStubs() after startTestApp(); each returns the calls it recorded.
 */
const calls = { cloudinaryUploads: [], cloudinaryDestroys: [], razorpayOrders: [] };

const installStubs = () => {
  const cloudinary = require('../../src/config/cloudinary');
  let uploadCount = 0;
  cloudinary.uploader.upload_stream = (options, callback) => {
    const { Writable } = require('node:stream');
    const chunks = [];
    return new Writable({
      write(chunk, encoding, done) {
        chunks.push(chunk);
        done();
      },
      final(done) {
        uploadCount += 1;
        calls.cloudinaryUploads.push({ options, bytes: Buffer.concat(chunks).length });
        callback(null, {
          secure_url: `https://res.cloudinary.test/${options.folder}/img${uploadCount}.png`,
          public_id: `${options.folder}/img${uploadCount}`,
          width: 1,
          height: 1,
          format: 'png',
        });
        done();
      },
    });
  };
  cloudinary.uploader.destroy = async (publicId) => {
    calls.cloudinaryDestroys.push(publicId);
    return { result: publicId.includes('missing') ? 'not found' : 'ok' };
  };

  const { setRazorpayClient } = require('../../src/controllers/paymentController');
  setRazorpayClient({
    orders: {
      create: async (options) => {
        calls.razorpayOrders.push(options);
        return { id: `order_stub${calls.razorpayOrders.length}`, ...options };
      },
    },
    payments: {
      fetch: async (id) => ({ id, status: 'failed', amount: 0, currency: 'INR' }),
    },
  });
  return calls;
};

/** The smallest valid PNG: 1x1 pixel. */
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

module.exports = { installStubs, calls, PNG_1PX };
