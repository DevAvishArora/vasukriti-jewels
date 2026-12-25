const transporter = require('../config/email');
const { isMailConfigured } = transporter;
const logger = require('./logger');
const {
  orderConfirmationTemplate,
  shippingUpdateTemplate,
  passwordResetTemplate,
  welcomeEmailTemplate,
  emailVerificationTemplate,
} = require('./emailTemplates');
const Settings = require('../models/Settings');

/**
 * The shop's contact email and phone from admin Settings, for the "Contact us" line of an email.
 * When they cannot be read the email goes out without that line (logged), never with a made-up
 * address.
 * @returns {Promise<{ email: string, phone: string }>}
 */
/**
 * Sends one email. Without mail configuration it throws instead of pretending to send, so every
 * caller logs the failure.
 */
const send = async (mailOptions) => {
  if (!isMailConfigured()) {
    throw new Error('mail is not configured (EMAIL_USER and EMAIL_PASS are not set)');
  }
  return transporter.sendMail({ ...mailOptions, from: `"Vasukriti" <${process.env.EMAIL_FROM || process.env.EMAIL_USER}>` });
};

const contactDetails = async () => {
  try {
    const settings = await Settings.findOne().select('contactEmail contactPhone').lean();
    return { email: settings?.contactEmail || '', phone: settings?.contactPhone || '' };
  } catch (error) {
    logger.warn(`Email sent without contact details: settings could not be read (${error.message})`);
    return { email: '', phone: '' };
  }
};

/**
 * Send order confirmation email
 * @param {Object} order - Order document with populated items
 * @param {Object} user - User document
 */
const sendOrderConfirmation = async (order, user) => {
  try {
    const mailOptions = {
      from: `"Vasukriti" <${process.env.EMAIL_USER}>`,
      to: user.email,
      subject: `Order Confirmation - #${order.orderNumber}`,
      html: orderConfirmationTemplate(order, await contactDetails()),
    };

    const info = await send(mailOptions);
    logger.info(`Order confirmation email sent: ${info.messageId}`);
    return info;
  } catch (error) {
    logger.error(`Error sending order confirmation email: ${error.message}`);
    // Don't throw error - email failure shouldn't break order flow
  }
};

/**
 * Send shipping update email
 * @param {Object} order - Order document
 * @param {Object} user - User document
 * @param {Object} trackingInfo - Tracking information {carrier, trackingNumber}
 */
const sendShippingUpdate = async (order, user, trackingInfo = null) => {
  try {
    const mailOptions = {
      from: `"Vasukriti" <${process.env.EMAIL_USER}>`,
      to: user.email,
      subject: `Your Order Has Been Shipped - #${order.orderNumber}`,
      html: shippingUpdateTemplate(order, trackingInfo, await contactDetails()),
    };

    const info = await send(mailOptions);
    logger.info(`Shipping update email sent: ${info.messageId}`);
    return info;
  } catch (error) {
    logger.error(`Error sending shipping update email: ${error.message}`);
    // Don't throw error - email failure shouldn't break order flow
  }
};

/**
 * Send password reset email
 * @param {Object} user - User document
 * @param {String} resetToken - Password reset token
 * @param {String} resetUrl - Password reset URL
 */
const sendPasswordReset = async (user, resetToken, resetUrl) => {
  try {
    const mailOptions = {
      from: `"Vasukriti" <${process.env.EMAIL_USER}>`,
      to: user.email,
      subject: 'Password Reset Request - Vasukriti',
      html: passwordResetTemplate(resetUrl, user.name, await contactDetails()),
    };

    const info = await send(mailOptions);
    logger.info(`Password reset email sent: ${info.messageId}`);
    return info;
  } catch (error) {
    logger.error(`Error sending password reset email: ${error.message}`);
    throw error; // Throw error for password reset - user needs to know if it failed
  }
};

/**
 * Send welcome email to new users
 * @param {Object} user - User document
 */
const sendWelcomeEmail = async (user) => {
  try {
    const mailOptions = {
      from: `"Vasukriti" <${process.env.EMAIL_USER}>`,
      to: user.email,
      subject: 'Welcome to Vasukriti! ',
      html: welcomeEmailTemplate(user.name, await contactDetails()),
    };

    const info = await send(mailOptions);
    logger.info(`Welcome email sent: ${info.messageId}`);
    return info;
  } catch (error) {
    logger.error(`Error sending welcome email: ${error.message}`);
    // Don't throw error - email failure shouldn't break registration flow
  }
};

/**
 * Send email verification to new users
 * @param {Object} user - User document
 * @param {String} verificationToken - Email verification token
 * @param {String} verificationUrl - Email verification URL
 */
const sendVerificationEmail = async (user, verificationToken, verificationUrl) => {
  try {
    const mailOptions = {
      from: `"Vasukriti" <${process.env.EMAIL_USER}>`,
      to: user.email,
      subject: 'Verify Your Email - Vasukriti',
      html: emailVerificationTemplate(verificationUrl, user.name, await contactDetails()),
    };

    const info = await send(mailOptions);
    logger.info(`Verification email sent: ${info.messageId}`);
    
    // If using Ethereal, log the preview URL
    if (process.env.EMAIL_HOST === 'smtp.ethereal.email') {
      const previewUrl = require('nodemailer').getTestMessageUrl(info);
      logger.info(`Ethereal preview: ${previewUrl}`);
    }
    
    return info;
  } catch (error) {
    logger.error(`Error sending verification email: ${error.message}`);
    throw error; // Throw error so caller knows email failed
  }
};

/**
 * Send a one-time sign-in code (password sign-in for the account is paused after failed attempts)
 * @param {{ email: string, name: string }} user
 * @param {string} code six digits
 */
const sendLoginCode = async (user, code) => {
  const html = `<p>Your Vasukriti sign-in code is</p>
<p style="font-size:28px;letter-spacing:6px;font-weight:bold">${code}</p>
<p>Enter it with your password within 10 minutes. Sign-in with your password alone was paused because
of many failed attempts. If you did not ask for this code, someone may be trying to guess your password:
consider resetting it.</p>`;
  const info = await send({ to: user.email, subject: 'Your Vasukriti sign-in code', html });
  logger.info(`Login code email sent: ${info.messageId}`);
  return info;
};

module.exports = {
  sendLoginCode,
  sendOrderConfirmation,
  sendShippingUpdate,
  sendPasswordReset,
  sendWelcomeEmail,
  sendVerificationEmail,
};
