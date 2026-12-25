'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AuthCard } from '@/components/client/auth-card';
import { useAuthStore } from '@/store/auth-store';
import { Loader2, ArrowRight } from 'lucide-react';
import axios from 'axios';
import { errorMessage } from '@/lib/api-error';
import { GoogleSignInButton } from '@/components/client/google-sign-in';
import { redirectTarget, useLocationSearch } from '@/lib/redirect';

export default function LoginPage() {
  const router = useRouter();
  const { login, googleLogin, isLoading } = useAuthStore();
  
  const [formData, setFormData] = useState({
    email: '',
    password: '',
  });
  const [error, setError] = useState('');
  // Password sign-in for this email is paused after many failed attempts: offer the reset
  const [paused, setPaused] = useState(false);
  const locationSearch = useLocationSearch();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setPaused(false);

    // Validation
    if (!formData.email || !formData.password) {
      setError('Please fill in all fields');
      return;
    }

    if (!/\S+@\S+\.\S+/.test(formData.email)) {
      setError('Please enter a valid email address');
      return;
    }

    try {
      await login({ email: formData.email, password: formData.password });
      // Back to where the shopper was sent from (?redirect=/checkout), or home
      router.push(redirectTarget('/'));
    } catch (err) {
      setPaused(axios.isAxiosError(err) && (err.response?.data as { code?: string } | undefined)?.code === 'LOGIN_PAUSED');
      setError(errorMessage(err, 'Failed to login. Please try again.'));
    }
  };

  const handleGoogle = async (credential: string) => {
    setError('');
    setPaused(false);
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
    <AuthCard title="Welcome Back" subtitle="Sign in to your account">
          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Error Alert */}
            {error && (
              <div className="border border-ruby/30 bg-ruby/5 p-4">
                <p className="text-sm text-ruby" role="alert">{error}</p>
                {paused && (
                  <Link href="/forgot-password" className="sf-hit mt-2 inline-block text-sm underline underline-offset-2">
                    Reset your password
                  </Link>
                )}
              </div>
            )}

            {/* Email Field */}
            <div className="space-y-2">
              <label htmlFor="email" className="sf-label">
                Email Address
              </label>
              <input
                id="email"
                name="email"
                autoComplete="email"
                type="email"
                placeholder="you@example.com"
                value={formData.email}
                onChange={handleChange}
                disabled={isLoading}
                className="sf-field"
                required
              />
            </div>

            {/* Password Field */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="password" className="sf-label">
                  Password
                </label>
                <Link
                  href="/forgot-password"
                  className="sf-hit text-xs uppercase tracking-wider hover:opacity-60 transition-opacity"
                  
                >
                  Forgot?
                </Link>
              </div>
              <input
                id="password"
                name="password"
                autoComplete="current-password"
                type="password"
                placeholder="Enter your password"
                value={formData.password}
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
                  Signing in...
                </>
              ) : (
                <>
                  Sign In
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
            <GoogleSignInButton context="signin" onCredential={handleGoogle} onError={setError} />
          </div>

          {/* Sign Up Link */}
          <div className="text-center">
            <p className="text-sm text-ink-muted">
              Don&apos;t have an account?{' '}
              <Link
                href={`/register${locationSearch}`}
                className="underline underline-offset-2 hover:opacity-60 transition-opacity"
                
              >
                Create one now
              </Link>
            </p>
            <p className="mt-3 text-sm text-ink-muted">
              Ordered without an account?{' '}
              <Link href="/find-order" className="underline underline-offset-2 hover:opacity-60 transition-opacity">
                Find your order
              </Link>
            </p>
          </div>
    </AuthCard>
  );
}
