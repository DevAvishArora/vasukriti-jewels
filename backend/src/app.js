const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const { notFound, errorHandler } = require('./middleware/error.middleware');
const {
  apiLimiter,
  loginIpLimiter,
  registerLimiter,
  passwordResetLimiter,
} = require('./middleware/rateLimit.middleware');
const { invalidateCacheOnWrite } = require('./middleware/cache.middleware');
const logger = require('./utils/logger');

const app = express();

// Render puts exactly one proxy hop in front of the app and appends the client address to
// X-Forwarded-For. Trusting one hop makes req.ip the real client, so rate limits are per client.
// Do not use `true`: then any client could pick its own IP by sending X-Forwarded-For.
app.set('trust proxy', 1);

// Compression middleware - compress all responses
app.use(compression());

// Middleware
app.use(helmet()); // Security headers

// CORS configuration - allow multiple origins
const allowedOrigins = [
  'http://localhost:3000',
  'http://localhost:3002',
  'https://vasukriti.vercel.app',
  'https://vasukriti.store',
  'https://www.vasukriti.store',
  'https://staging.vasukriti.store',
  'https://dev.vasukriti.store',
  process.env.FRONTEND_URL
].filter(Boolean);

app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true);
    
    if (allowedOrigins.indexOf(origin) !== -1 || origin.endsWith('.vercel.app') || origin.endsWith('.vasukriti.store')) {
      callback(null, true);
    } else {
      const error = new Error('Not allowed by CORS');
      error.status = 403;
      callback(error);
    }
  },
  credentials: true,
}));

// Rate limiting, before the body parsers so that malformed or oversized bodies count too.
// Login adds a second, per-account limiter after parsing (routes/auth.routes.js); verification
// emails are limited per user after authentication (auth and user routes).
app.use('/api', apiLimiter);
app.post('/api/auth/register', registerLimiter);
app.post('/api/auth/login', loginIpLimiter);
app.post(['/api/auth/forgot-password', '/api/auth/reset-password'], passwordResetLimiter);

// Razorpay signs the exact bytes it sends, so the webhook keeps its raw body.
// express.json() below then skips this request because its body is already read.
app.post('/api/payment/webhook', express.raw({ type: '*/*', limit: '1mb' }));

app.use(express.json()); // Body parser
app.use(express.urlencoded({ extended: true }));
// No body key may be a MongoDB operator ('$set') or a sub-document path ('rating.average')
app.use(require('./middleware/rejectOperatorKeys.middleware').rejectOperatorKeys);
app.use(cookieParser()); // Cookie parser

// Logging
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
} else {
  app.use(morgan('combined', {
    stream: {
      write: (message) => logger.info(message.trim()),
    },
  }));
}

// Health check routes (before auth middleware)
app.use('/api', require('./routes/health.routes'));

// Root Health check
app.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Server is running',
    timestamp: new Date().toISOString(),
  });
});

// Routes
// Every route below needs the database: fail fast with 503 while it is down
app.use('/api', require('./middleware/requireDatabase.middleware'));

// Drop cached public responses after any successful write that makes them stale
app.use('/api', invalidateCacheOnWrite);

app.use('/api/auth', require('./routes/auth.routes'));
app.use('/api/products', require('./routes/product.routes'));
app.use('/api/categories', require('./routes/category.routes'));
app.use('/api/orders', require('./routes/order.routes'));
app.use('/api/customers', require('./routes/customer.routes'));
app.use('/api/analytics', require('./routes/analytics.routes'));
app.use('/api/users', require('./routes/user.routes'));
app.use('/api/inventory', require('./routes/inventory.routes'));
app.use('/api/coupons', require('./routes/coupon.routes'));
app.use('/api/settings', require('./routes/settings.routes'));
app.use('/api/reviews', require('./routes/review.routes'));
app.use('/api/addresses', require('./routes/address.routes'));
app.use('/api/contact', require('./routes/contact.routes'));
app.use('/api/payment', require('./routes/payment.routes'));
app.use('/api/cms', require('./routes/cmsRoutes'));
app.use('/api/upload', require('./routes/upload.routes'));
app.use('/api/page-content', require('./routes/pageContent'));
app.use('/api/why-choose-us', require('./routes/whyChooseUs.routes'));
// Address help for the forms: PIN code and current location lookups
app.use('/api/location', require('./routes/location.routes'));

// Root route
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'Welcome to Vasukriti API',
    version: '1.0.0',
  });
});

// Error Handling
app.use(notFound);
app.use(errorHandler);

module.exports = app;
