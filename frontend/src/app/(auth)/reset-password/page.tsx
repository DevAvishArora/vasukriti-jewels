'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage, fieldErrors } from '@/lib/api-error';
import { AuthCard, authButtonClass, authInputClass } from '@/components/client/auth-card';

function ResetPasswordForm() {
  const router = useRouter();
  // The emailed link is /reset-password?token=…
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!token) {
    return (
      <AuthCard title="Reset link missing">
        <p className="text-sm font-light text-gray-700">
          This page needs the link from the password reset email. Ask for a new one if it has expired.
        </p>
        <p className="mt-6 text-sm font-light">
          <Link href="/forgot-password" className="underline" style={{ color: '#7e1219' }}>
            Send a new reset link
          </Link>
        </p>
      </AuthCard>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 6) {
      setError('Password must be at least 6 characters long');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match');
      return;
    }
    setSaving(true);
    try {
      await axiosInstance.post('/auth/reset-password', { token, newPassword: password });
      toast.success('Password changed. Please sign in with your new password.');
      router.push('/login');
    } catch (err) {
      setError(fieldErrors(err).newPassword || errorMessage(err, 'The password could not be reset. The link may have expired.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AuthCard title="Choose a new password">
      <form onSubmit={handleSubmit} className="space-y-6" noValidate>
        {error && (
          <div className="p-4 border border-red-200 bg-red-50 text-sm font-light text-red-900" role="alert">
            {error}{' '}
            <Link href="/forgot-password" className="underline">
              Send a new link
            </Link>
          </div>
        )}
        <div className="space-y-2">
          <label htmlFor="password" className="block text-xs font-light uppercase tracking-wider text-gray-900">
            New Password
          </label>
          <input
            id="password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={saving}
            className={authInputClass}
            required
          />
        </div>
        <div className="space-y-2">
          <label htmlFor="confirmPassword" className="block text-xs font-light uppercase tracking-wider text-gray-900">
            Confirm New Password
          </label>
          <input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            disabled={saving}
            className={authInputClass}
            required
          />
        </div>
        <button type="submit" disabled={saving} className={authButtonClass} style={{ backgroundColor: '#7e1219' }}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          {saving ? 'Saving...' : 'Change password'}
        </button>
      </form>
    </AuthCard>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordForm />
    </Suspense>
  );
}
