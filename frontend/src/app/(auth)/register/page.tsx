'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuthStore } from '@/store/auth-store';
import { Loader2, ArrowRight } from 'lucide-react';
import { motion } from 'framer-motion';
import { errorMessage, fieldErrors } from '@/lib/api-error';
import { redirectTarget, useLocationSearch } from '@/lib/redirect';

// The server accepts Indian mobile numbers (validator's isMobilePhone 'en-IN'), after dropping
// spaces, dashes and brackets: an optional +91, 91 or 0, then 10 digits starting 6 to 9
const INDIAN_MOBILE = /^(\+?91|0)?[6-9]\d{9}$/;

const FIELD_LABELS: Record<string, string> = {
  fullName: 'Full name',
  email: 'Email',
  phone: 'Phone',
  password: 'Password',
};

export default function RegisterPage() {
  const router = useRouter();
  const { register, isLoading } = useAuthStore();
  
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
    phone: '',
  });
  const [error, setError] = useState('');
  const locationSearch = useLocationSearch();
  const [errorsByField, setErrorsByField] = useState<Record<string, string>>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setErrorsByField({});

    // Validation
    if (!formData.fullName || !formData.email || !formData.password || !formData.confirmPassword) {
      setError('Please fill in all required fields');
      return;
    }

    if (!/\S+@\S+\.\S+/.test(formData.email)) {
      setError('Please enter a valid email address');
      return;
    }

    if (formData.password.length < 6) {
      setError('Password must be at least 6 characters long');
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    if (/[<>]/.test(formData.fullName)) {
      setErrorsByField({ fullName: 'Please use letters only in your name' });
      return;
    }

    if (formData.phone && !INDIAN_MOBILE.test(formData.phone.replace(/[\s()-]/g, ''))) {
      setErrorsByField({ phone: 'Please enter a valid 10-digit Indian mobile number' });
      return;
    }

    try {
      await register({
        fullName: formData.fullName,
        email: formData.email,
        password: formData.password,
        phone: formData.phone || undefined,
      });
      router.push(redirectTarget('/'));
    } catch (err) {
      const byField = fieldErrors(err);
      setErrorsByField(byField);
      // Field errors show under their fields; anything else (429, 500) shows at the top
      const unplaced = Object.keys(byField).filter((field) => !FIELD_LABELS[field]);
      if (Object.keys(byField).length === 0 || unplaced.length > 0) {
        setError(errorMessage(err, 'Failed to register. Please try again.'));
      }
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-white px-4 py-12">
      <div className="w-full max-w-md">
        {/* Logo/Brand */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="text-center mb-12"
        >
          <Link href="/">
            <h1 className="text-2xl font-light text-gray-900 uppercase tracking-widest mb-2">
              Vasukriti
            </h1>
          </Link>
          <p className="text-xs font-light uppercase tracking-wider" style={{ color: '#7e1219' }}>
            Jewels
          </p>
        </motion.div>

        {/* Form Card */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.1 }}
          className="bg-white border-2 border-gray-900 p-8"
        >
          {/* Header */}
          <div className="mb-8">
            <h2 className="text-2xl font-light tracking-wide text-gray-900 mb-2">
              Create Account
            </h2>
            <p className="text-xs font-light text-gray-500 uppercase tracking-wider">
              Join Vasukriti today
            </p>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Error Alert */}
            {error && (
              <div className="border border-red-200 bg-red-50 p-4">
                <p className="text-sm font-light text-red-900">{error}</p>
              </div>
            )}

            {/* Full Name Field */}
            <div className="space-y-2">
              <label htmlFor="fullName" className="block text-xs font-light uppercase tracking-wider text-gray-900">
                Full Name *
              </label>
              <input
                id="fullName"
                name="fullName"
                aria-invalid={!!errorsByField.fullName}
                type="text"
                placeholder="John Doe"
                value={formData.fullName}
                onChange={handleChange}
                disabled={isLoading}
                className="w-full px-4 py-3 border border-gray-200 text-sm font-light text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-gray-900 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                required
              />
              {errorsByField.fullName && (
                <p className="text-xs text-red-700" role="alert">{errorsByField.fullName}</p>
              )}
            </div>

            {/* Email Field */}
            <div className="space-y-2">
              <label htmlFor="email" className="block text-xs font-light uppercase tracking-wider text-gray-900">
                Email Address *
              </label>
              <input
                id="email"
                name="email"
                aria-invalid={!!errorsByField.email}
                type="email"
                placeholder="you@example.com"
                value={formData.email}
                onChange={handleChange}
                disabled={isLoading}
                className="w-full px-4 py-3 border border-gray-200 text-sm font-light text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-gray-900 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                required
              />
              {errorsByField.email && (
                <p className="text-xs text-red-700" role="alert">{errorsByField.email}</p>
              )}
            </div>

            {/* Phone Field */}
            <div className="space-y-2">
              <label htmlFor="phone" className="block text-xs font-light uppercase tracking-wider text-gray-900">
                Phone Number
              </label>
              <input
                id="phone"
                name="phone"
                aria-invalid={!!errorsByField.phone}
                type="tel"
                placeholder="+91 98765 43210"
                value={formData.phone}
                onChange={handleChange}
                disabled={isLoading}
                className="w-full px-4 py-3 border border-gray-200 text-sm font-light text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-gray-900 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              />
              {errorsByField.phone && (
                <p className="text-xs text-red-700" role="alert">{errorsByField.phone}</p>
              )}
              <p className="text-xs font-light text-gray-500">Optional</p>
            </div>

            {/* Password Field */}
            <div className="space-y-2">
              <label htmlFor="password" className="block text-xs font-light uppercase tracking-wider text-gray-900">
                Password *
              </label>
              <input
                id="password"
                name="password"
                aria-invalid={!!errorsByField.password}
                type="password"
                placeholder="••••••••"
                value={formData.password}
                onChange={handleChange}
                disabled={isLoading}
                className="w-full px-4 py-3 border border-gray-200 text-sm font-light text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-gray-900 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                required
              />
              {errorsByField.password && (
                <p className="text-xs text-red-700" role="alert">{errorsByField.password}</p>
              )}
              <p className="text-xs font-light text-gray-500">Must be at least 6 characters</p>
            </div>

            {/* Confirm Password Field */}
            <div className="space-y-2">
              <label htmlFor="confirmPassword" className="block text-xs font-light uppercase tracking-wider text-gray-900">
                Confirm Password *
              </label>
              <input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                placeholder="••••••••"
                value={formData.confirmPassword}
                onChange={handleChange}
                disabled={isLoading}
                className="w-full px-4 py-3 border border-gray-200 text-sm font-light text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-gray-900 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                required
              />
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full px-6 py-4 text-sm font-light uppercase tracking-wider text-white hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              style={{ backgroundColor: '#7e1219' }}
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Creating account...
                </>
              ) : (
                <>
                  Create Account
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          {/* Divider */}
          <div className="my-8 flex items-center gap-4">
            <div className="flex-1 h-px bg-gray-200" />
            <span className="text-xs font-light text-gray-500 uppercase tracking-wider">Or</span>
            <div className="flex-1 h-px bg-gray-200" />
          </div>

          {/* Sign In Link */}
          <div className="text-center">
            <p className="text-sm font-light text-gray-600">
              Already have an account?{' '}
              <Link
                href={`/login${locationSearch}`}
                className="font-light underline underline-offset-2 hover:opacity-60 transition-opacity"
                style={{ color: '#7e1219' }}
              >
                Sign in
              </Link>
            </p>
          </div>
        </motion.div>

        {/* Back to Home */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.4, delay: 0.2 }}
          className="text-center mt-8"
        >
          <Link
            href="/"
            className="text-xs font-light uppercase tracking-wider text-gray-500 hover:text-gray-900 transition-colors"
          >
            ← Back to Home
          </Link>
        </motion.div>
      </div>
    </div>
  );
}
