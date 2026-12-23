require('dotenv').config();
const app = require('./src/app');
const connectDB = require('./src/config/database');
const logger = require('./src/utils/logger');

const PORT = process.env.PORT || 5000;
const isProduction = process.env.NODE_ENV === 'production';

let server;
let isDBConnected = false;

// Initialize server
const startServer = async () => {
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

// Handle unhandled promise rejections
process.on('unhandledRejection', (err) => {
  logger.error(`Unhandled Rejection: ${err.message}`);
  console.log('Shutting down server due to unhandled promise rejection');
  server.close(() => process.exit(1));
});

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
  logger.error(`Uncaught Exception: ${err.message}`);
  console.log('Shutting down server due to uncaught exception');
  process.exit(1);
});
