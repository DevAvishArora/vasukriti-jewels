'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { AuthCard, authButtonClass, authInputClass } from '@/components/client/auth-card';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/\S+@\S+\.\S+/.test(email)) {
      setError('Please enter a valid email address');
      return;
    }
    setSending(true);
    try {
      // The server answers the same whether or not the account exists
      await axiosInstance.post('/auth/forgot-password', { email: email.trim() });
      setSent(true);
    } catch (err) {
      setError(errorMessage(err, 'The reset link could not be sent. Please try again.'));
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    return (
      <AuthCard title="Check your email">
        <p className="text-sm font-light text-gray-700" role="status">
          If an account exists for {email.trim()}, we have sent it a link to reset the password. The link works for one hour.
        </p>
        <p className="mt-6 text-sm font-light">
          <Link href="/login" className="underline" style={{ color: '#7e1219' }}>
            Back to sign in
          </Link>
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Forgot your password?" subtitle="Enter your email and we will send you a link to reset it.">
      <form onSubmit={handleSubmit} className="space-y-6" noValidate>
        {error && (
          <p className="p-4 border border-red-200 bg-red-50 text-sm font-light text-red-900" role="alert">
            {error}
          </p>
        )}
        <div className="space-y-2">
          <label htmlFor="email" className="block text-xs font-light uppercase tracking-wider text-gray-900">
            Email Address
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={sending}
            className={authInputClass}
            required
          />
        </div>
        <button type="submit" disabled={sending} className={authButtonClass} style={{ backgroundColor: '#7e1219' }}>
          {sending && <Loader2 className="h-4 w-4 animate-spin" />}
          {sending ? 'Sending...' : 'Send reset link'}
        </button>
        <p className="text-center text-sm font-light">
          <Link href="/login" className="underline" style={{ color: '#7e1219' }}>
            Back to sign in
          </Link>
        </p>
      </form>
    </AuthCard>
  );
}
