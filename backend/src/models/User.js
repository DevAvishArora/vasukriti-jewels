const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const isEmail = require('validator/lib/isEmail');

const USER_ROLES = ['customer', 'staff', 'admin'];

const addressSchema = new mongoose.Schema({
  label: {
    type: String,
    enum: ['home', 'work', 'other'],
    default: 'home',
  },
  fullName: {
    type: String,
    required: true,
  },
  phone: {
    type: String,
    required: true,
  },
  addressLine1: {
    type: String,
    required: true,
  },
  addressLine2: String,
  city: {
    type: String,
    required: true,
  },
  state: {
    type: String,
    required: true,
  },
  pincode: {
    type: String,
    required: true,
  },
  isDefault: {
    type: Boolean,
    default: false,
  },
});

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: [true, 'Please provide your full name'],
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'Please provide your email'],
      unique: true,
      lowercase: true,
      trim: true,
      // validator's isEmail accepts plus-addresses and long TLDs (.store, .online)
      validate: {
        validator: (value) => isEmail(value),
        message: 'Please provide a valid email',
      },
    },
    password: {
      type: String,
      // Not required: an account made with Google has no password until its owner sets one with
      // "Forgot password". Every route that sets a password requires and checks it.
      minlength: 8,
      select: false,
    },
    phone: {
      type: String,
      trim: true,
    },
    avatar: {
      type: String,
      default: '',
    },
    role: {
      type: String,
      enum: USER_ROLES,
      default: 'customer',
    },
    addresses: [addressSchema],
    wishlist: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Product',
      },
    ],
    isActive: {
      type: Boolean,
      default: true,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    // Token hashes never leave the server: select: false keeps them out of every response
    verificationToken: { type: String, select: false },
    verificationTokenExpires: { type: Date, select: false },
    resetPasswordToken: { type: String, select: false },
    resetPasswordExpires: { type: Date, select: false },
    // The address the reset link was sent to: a reset proves that inbox only if it is still the account's
    resetPasswordEmail: { type: String, select: false },
    // One-time sign-in code, emailed while password sign-in for the email is paused (loginThrottle)
    loginCodeHash: { type: String, select: false },
    loginCodeExpires: { type: Date, select: false },
    loginCodeAttempts: { type: Number, select: false },
    loginCodeSentAt: { type: Date, select: false },
    // Sessions started before this moment are no longer valid (utils/sessions.js), set in the
    // same write that hands an account to a new owner
    sessionsValidAfter: { type: Date, default: null },
    // Set when the account has signed in with Google (the Google account's stable id, "sub")
    googleId: { type: String, select: false },
  },
  {
    timestamps: true,
  }
);

/**
 * bcrypt cost. BCRYPT_ROUNDS may raise it; it never goes below 10. Each step doubles the time an
 * attacker needs per guess (12 is about 250 ms per hash on a small server).
 */
const MIN_BCRYPT_ROUNDS = 10;
const DEFAULT_BCRYPT_ROUNDS = 12;
const bcryptRounds = () => {
  const configured = Number.parseInt(process.env.BCRYPT_ROUNDS, 10);
  if (!Number.isInteger(configured)) return DEFAULT_BCRYPT_ROUNDS;
  return Math.min(Math.max(configured, MIN_BCRYPT_ROUNDS), 15);
};

// Hash password before saving
userSchema.pre('save', async function () {
  if (!this.isModified('password')) {
    return;
  }

  // A hashing error rejects this promise, which fails the save
  this.password = await bcrypt.hash(this.password, bcryptRounds());
});

// Method to compare password
userSchema.methods.matchPassword = async function (enteredPassword) {
  if (typeof enteredPassword !== 'string' || typeof this.password !== 'string') return false;
  return await bcrypt.compare(enteredPassword, this.password);
};

/** True when the stored hash was made with a lower cost than the current one (re-hash at login). */
userSchema.methods.passwordNeedsRehash = function () {
  try {
    return bcrypt.getRounds(this.password) < bcryptRounds();
  } catch {
    return false;
  }
};

// Ensure only one default address per user
userSchema.pre('save', function () {
  if (this.addresses && this.addresses.length > 0) {
    const defaultAddresses = this.addresses.filter((addr) => addr.isDefault);
    if (defaultAddresses.length > 1) {
      // Keep only the first default and set others to false
      let foundFirst = false;
      this.addresses.forEach((addr) => {
        if (addr.isDefault) {
          if (foundFirst) {
            addr.isDefault = false;
          }
          foundFirst = true;
        }
      });
    }
  }
});

const User = mongoose.model('User', userSchema);

module.exports = User;
module.exports.USER_ROLES = USER_ROLES;
module.exports.bcryptRounds = bcryptRounds;
