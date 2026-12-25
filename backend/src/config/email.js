const nodemailer = require('nodemailer');
const logger = require('../utils/logger');

/**
 * Mail needs EMAIL_USER and EMAIL_PASS (and EMAIL_HOST unless it is Gmail). Without them no
 * verification, reset or order email can go out, which is logged as an error at boot and on every
 * attempted send: never a silent no-op.
 */
const isMailConfigured = () => Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASS);

// Give up on an unreachable or silent mail server quickly instead of after minutes.
// Sends run in the background, so these bound how long a failed send keeps a connection open.
const SMTP_TIMEOUTS = {
  connectionTimeout: 10000,
  greetingTimeout: 10000,
  socketTimeout: 20000,
};

// Create reusable transporter
const createTransporter = () => {
  // Check if using Ethereal or custom SMTP
  if (process.env.EMAIL_HOST && process.env.EMAIL_HOST !== 'smtp.gmail.com') {
    // Ethereal or other SMTP service
    console.log(`📧 Using email service: ${process.env.EMAIL_HOST}`);
    return nodemailer.createTransport({
      host: process.env.EMAIL_HOST,
      port: Number.parseInt(process.env.EMAIL_PORT) || 587,
      secure: false, // true for 465, false for other ports
      ...SMTP_TIMEOUTS,
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    });
  }
  
  if (process.env.NODE_ENV === 'production') {
    // Production configuration (SendGrid example)
    return nodemailer.createTransport({
      host: process.env.EMAIL_HOST || 'smtp.sendgrid.net',
      port: Number.parseInt(process.env.EMAIL_PORT) || 587,
      secure: false, // true for 465, false for other ports
      ...SMTP_TIMEOUTS,
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    });
  }

  // Development configuration (Gmail example)
  // Note: For Gmail, you need to enable "Less secure app access" or use App Password
  console.log('📧 Using Gmail service');
  return nodemailer.createTransport({
    service: 'gmail',
    ...SMTP_TIMEOUTS,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  });
};

const transporter = createTransporter();

if (process.env.NODE_ENV !== 'test' && !isMailConfigured()) {
  logger.error(
    'Mail is NOT configured (set EMAIL_HOST, EMAIL_PORT, EMAIL_USER, EMAIL_PASS): verification, password reset and order emails will not be sent'
  );
}

// Verify transporter configuration (not in tests, which never talk to a mail server)
if (process.env.NODE_ENV !== 'test' && isMailConfigured()) transporter.verify((error) => {
  if (error) {
    logger.error(`Email transporter verification failed: ${error.message}`);
    console.error('💡 Tip: Run "node setup-ethereal.js" to get test email credentials');
  } else {
    console.log('✅ Email service is ready');
    if (process.env.EMAIL_HOST === 'smtp.ethereal.email') {
      console.log('📧 Using Ethereal Email (test mode)');
      console.log('   Emails won\'t be delivered but can be viewed at: https://ethereal.email');
    }
  }
});

module.exports = transporter;
module.exports.isMailConfigured = isMailConfigured;
