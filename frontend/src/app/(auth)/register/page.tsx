'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AuthCard } from '@/components/client/auth-card';
import { useAuthStore } from '@/store/auth-store';
import { Loader2, ArrowRight } from 'lucide-react';
import { errorMessage, fieldErrors } from '@/lib/api-error';
import { redirectTarget, useLocationSearch } from '@/lib/redirect';
import { GoogleSignInButton } from '@/components/client/google-sign-in';

import { PhoneField } from '@/components/client/forms/phone-field';
import { phoneValueProblem, phoneValueToE164 } from '@/lib/phone';
import { emailProblem } from '@/lib/email';

const FIELD_LABELS: Record<string, string> = {
  fullName: 'Full name',
  email: 'Email',
  phone: 'Phone',
  password: 'Password',
};

export default function RegisterPage() {
  const router = useRouter();
  const { register, googleLogin, isLoading } = useAuthStore();
  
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

    // The server's own check (validator's isEmail), shown under the field
    const badEmail = emailProblem(formData.email);
    if (badEmail) {
      setErrorsByField({ email: badEmail });
      return;
    }

    if (formData.password.length < 8) {
      setError('Password must be at least 8 characters long');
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

    // Optional; a mobile number, sent as E.164 (lib/phone.ts, the server's rules)
    const badPhone = phoneValueProblem(formData.phone, false);
    if (badPhone) {
      setErrorsByField({ phone: badPhone });
      return;
    }

    try {
      await register({
        fullName: formData.fullName,
        email: formData.email,
        password: formData.password,
        phone: phoneValueToE164(formData.phone) ?? undefined,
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

  const handleGoogle = async (credential: string) => {
    setError('');
    try {
      await googleLogin(credential);
      router.push(redirectTarget('/'));
    } catch (err) {
      setError(errorMessage(err, 'Google sign-in failed. Please try again.'));
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

  return (
    <AuthCard title="Create Account" subtitle="Join Vasukriti today">
          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Error Alert */}
            {error && (
              <div className="border border-ruby/30 bg-ruby/5 p-4">
                <p className="text-sm text-ruby" role="alert">{error}</p>
              </div>
            )}

            {/* Full Name Field */}
            <div className="space-y-2">
              <label htmlFor="fullName" className="sf-label">
                Full Name *
              </label>
              <input
                id="fullName"
                name="fullName"
                autoComplete="name"
                aria-invalid={!!errorsByField.fullName}
                type="text"
                placeholder="John Doe"
                value={formData.fullName}
                onChange={handleChange}
                disabled={isLoading}
                className="sf-field"
                required
              />
              {errorsByField.fullName && (
                <p className="text-xs text-ruby" role="alert">{errorsByField.fullName}</p>
              )}
            </div>

            {/* Email Field */}
            <div className="space-y-2">
              <label htmlFor="email" className="sf-label">
                Email Address *
              </label>
              <input
                id="email"
                name="email"
                autoComplete="email"
                aria-invalid={!!errorsByField.email}
                type="email"
                placeholder="you@example.com"
                value={formData.email}
                onChange={(event) => {
                  handleChange(event);
                  // A shown error goes as soon as the address is right
                  if (errorsByField.email && !emailProblem(event.target.value)) setErrorsByField(({ email: _gone, ...rest }) => rest);
                }}
                onBlur={() => {
                  const problem = formData.email ? emailProblem(formData.email) : null;
                  if (problem) setErrorsByField((current) => ({ ...current, email: problem }));
                }}
                disabled={isLoading}
                className="sf-field"
                required
              />
              {errorsByField.email && (
                <p className="text-xs text-ruby" role="alert">{errorsByField.email}</p>
              )}
            </div>

            {/* Phone Field */}
            <PhoneField
              id="phone"
              name="phone"
              label="Phone Number"
              value={formData.phone}
              onChange={(phone) => {
                setFormData((current) => ({ ...current, phone }));
                if (errorsByField.phone && !phoneValueProblem(phone, false)) setErrorsByField(({ phone: _gone, ...rest }) => rest);
              }}
              onBlur={() => {
                const problem = phoneValueProblem(formData.phone, false);
                if (problem) setErrorsByField((current) => ({ ...current, phone: problem }));
              }}
              disabled={isLoading}
              error={errorsByField.phone}
              hint="Optional. For delivery updates on your orders."
            />

            {/* Password Field */}
            <div className="space-y-2">
              <label htmlFor="password" className="sf-label">
                Password *
              </label>
              <input
                id="password"
                name="password"
                autoComplete="new-password"
                aria-invalid={!!errorsByField.password}
                type="password"
                placeholder="••••••••"
                value={formData.password}
                onChange={handleChange}
                disabled={isLoading}
                className="sf-field"
                required
              />
              {errorsByField.password && (
                <p className="text-xs text-ruby" role="alert">{errorsByField.password}</p>
              )}
              <p className="text-xs text-ink-muted">At least 8 characters. Common passwords are refused.</p>
            </div>

            {/* Confirm Password Field */}
            <div className="space-y-2">
              <label htmlFor="confirmPassword" className="sf-label">
                Confirm Password *
              </label>
              <input
                id="confirmPassword"
                name="confirmPassword"
                autoComplete="new-password"
                type="password"
                placeholder="••••••••"
                value={formData.confirmPassword}
                onChange={handleChange}
                disabled={isLoading}
                className="sf-field"
                required
              />
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading}
              className="sf-btn sf-btn-jade w-full"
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
            <div className="flex-1 h-px bg-ivory-deep" />
            <span className="text-xs text-ink-muted uppercase tracking-wider">Or</span>
            <div className="flex-1 h-px bg-ivory-deep" />
          </div>

          <div className="mb-6">
            <GoogleSignInButton context="signup" onCredential={handleGoogle} onError={setError} />
          </div>

          {/* Sign In Link */}
          <div className="text-center">
            <p className="text-sm text-ink-muted">
              Already have an account?{' '}
              <Link
                href={`/login${locationSearch}`}
                className="underline underline-offset-2 hover:opacity-60 transition-opacity"
                
              >
                Sign in
              </Link>
            </p>
          </div>
    </AuthCard>
  );
}
