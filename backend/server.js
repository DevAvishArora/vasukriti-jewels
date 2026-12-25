require('dotenv').config();
const app = require('./src/app');
const connectDB = require('./src/config/database');
const logger = require('./src/utils/logger');
const { expireUnpaidOrders } = require('./src/controllers/orderController');
const { assertAuthSecrets } = require('./src/config/authSecrets');
const { dropStaffGoogleLinks } = require('./src/utils/googleAuth');
const mongoose = require('mongoose');
const { removeStoredSettingsSecrets } = require('./src/utils/settingsSecrets');

// Staff and admin accounts never sign in with Google: remove any link left from before
const unlinkStaffFromGoogle = () =>
  dropStaffGoogleLinks()
    .then((count) => count > 0 && logger.warn(`Removed Google sign-in from ${count} staff or admin account(s)`))
    .catch((error) => logger.error(`Could not remove Google sign-in from staff accounts: ${error.message}`));

// Payment and mail credentials live only in the environment: unset any copy an older admin
// Settings page stored in the database (idempotent; names only are logged, never values)
const removeOldSettingsSecrets = () =>
  removeStoredSettingsSecrets(mongoose.connection.collection('settings'))
    .then(({ modified, sections }) => {
      if (modified > 0) logger.warn(`Removed stored settings sections no longer used: ${sections.join(', ')}`);
    })
    .catch((error) => logger.error(`Could not remove old credentials from settings: ${error.message}`));

const PORT = process.env.PORT || 5000;
const isProduction = process.env.NODE_ENV === 'production';

let server;
let isDBConnected = false;
let expiryTimer = null;

// Every 5 minutes, cancel online orders left unpaid for ORDER_PAYMENT_TTL_MINUTES (default 30)
// and give back their stock and coupon use. Runs only while the database is connected.
const startUnpaidOrderExpiry = () => {
  if (expiryTimer) return;
  const ttlMinutes = Number(process.env.ORDER_PAYMENT_TTL_MINUTES) || 30;
  expiryTimer = setInterval(async () => {
    if (!isDBConnected) return;
    try {
      const expired = await expireUnpaidOrders({ ttlMinutes });
      if (expired > 0) logger.info(`Expired ${expired} unpaid online order(s)`);
    } catch (error) {
      logger.error(`Unpaid order expiry failed: ${error.message}`);
    }
  }, 5 * 60 * 1000);
  expiryTimer.unref();
};

// Initialize server
const startServer = async () => {
  // Weak or missing token secrets stop production and staging here (development only warns)
  try {
    assertAuthSecrets(logger);
  } catch {
    process.exit(1);
  }
  console.log('🚀 Starting server initialization...');
  console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`Port: ${PORT}`);
  
  if (isProduction) {
    // In production, open the port first so the host's health check passes at once;
    // API routes answer 503 until the database connects (see requireDatabase middleware).
    server = app.listen(PORT, () => {
      logger.info(`Server running in ${process.env.NODE_ENV} mode on port ${PORT}`);
      console.log(`✅ Server listening on port ${PORT}; connecting to the database...`);
    });
    try {
      await connectDB();
      isDBConnected = true;
      startUnpaidOrderExpiry();
      unlinkStaffFromGoogle();
      removeOldSettingsSecrets();
      console.log('🎉 Server is ready to accept requests');
    } catch (error) {
      logger.error(`Initial database connection failed: ${error.message}`);
      console.log('📡 Will keep attempting to connect in the background...');
      retryConnectionInBackground();
    }
    return;
  }

  // In development, fail fast: there is no point serving without a database
  try {
    await connectDB();
    isDBConnected = true;
    startUnpaidOrderExpiry();
    unlinkStaffFromGoogle();
    removeOldSettingsSecrets();
  } catch (error) {
    console.error('❌ Exiting: cannot start development server without database:', error.message);
    process.exit(1);
  }
  server = app.listen(PORT, () => {
    logger.info(`Server running in ${process.env.NODE_ENV} mode on port ${PORT}`);
    console.log(`✅ Server running on http://localhost:${PORT}`);
  });
};

// Background retry function for production.
// Keeps trying for as long as the process lives (backing off to once every 5 minutes),
// so a database outage heals on its own once the database is reachable again.
const retryConnectionInBackground = () => {
  let attempt = 0;
  const baseDelay = 30000; // 30 seconds
  const maxDelay = 5 * 60 * 1000; // 5 minutes

  const retry = async () => {
    attempt++;
    try {
      console.log(`\n🔄 Background reconnection attempt ${attempt}...`);
      await connectDB(1, 5000);
      isDBConnected = true;
      startUnpaidOrderExpiry();
      unlinkStaffFromGoogle();
      removeOldSettingsSecrets();
      console.log('✅ Database connected successfully in background!');
      logger.info(`Database reconnected after ${attempt} background attempt(s)`);
    } catch (error) {
      const wait = Math.min(baseDelay * attempt, maxDelay);
      logger.error(`Background DB reconnection attempt ${attempt} failed: ${error.message}`);
      console.log(`⏳ Next attempt in ${wait / 1000} seconds...`);
      setTimeout(retry, wait);
    }
  };

  setTimeout(retry, baseDelay);
};

// Start the server
startServer();

// An unhandled promise rejection is logged in full and the server keeps serving. It used to shut
// the server down, which turned one stray rejection (a third-party client's promise nobody
// awaits, as Cloudinary's upload stream made on every failed upload) into an outage for every
// visitor. An uncaught exception still exits below: the process state is unknown after one.
process.on('unhandledRejection', (reason) => {
  const detail = reason instanceof Error ? reason.stack || reason.message : require('node:util').inspect(reason, { depth: 3 });
  logger.error(`Unhandled Rejection: ${detail}`);
});

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
  logger.error(`Uncaught Exception: ${err.message}`);
  console.log('Shutting down server due to uncaught exception');
  process.exit(1);
});
