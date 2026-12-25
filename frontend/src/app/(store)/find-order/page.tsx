'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Loader2, Mail } from 'lucide-react';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage, fieldErrors } from '@/lib/api-error';
import { emailProblem } from '@/lib/email';
import { useAuthStore } from '@/store/auth-store';
import { useHydrated } from '@/hooks/use-require-auth';

/**
 * "Find my order", for a guest who lost their private link: the email the order was placed with and
 * its number. The shop emails a new link to that address when they match, and answers the same
 * either way, so the page never says whether an order or an email exists.
 */
export default function FindOrderPage() {
  const [email, setEmail] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const hydrated = useHydrated();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFailure(null);
    const problems: Record<string, string> = {};
    const badEmail = emailProblem(email);
    if (badEmail) problems.email = badEmail;
    if (!/^[A-Za-z0-9-]{4,40}$/.test(orderNumber.trim().replace(/^#/, ''))) {
      problems.orderNumber = 'Please enter the order number from your confirmation, like VJ2612MJ8Q2K3XA7F0P';
    }
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;
    setSending(true);
    try {
      const response = await axiosInstance.post('/guest/orders/find', {
        email: email.trim(),
        orderNumber: orderNumber.trim().replace(/^#/, ''),
      });
      setSent(response.data?.message ?? 'If an order with that number was placed with that email, we have emailed its link there.');
    } catch (error) {
      const byField = fieldErrors(error);
      if (Object.keys(byField).length > 0) setErrors(byField);
      else setFailure(errorMessage(error, 'Something went wrong. Please try again.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl px-4 pb-20 pt-8 sm:pt-12">
      <h1 className="sf-page-title text-center">Find my order</h1>
      <p className="mx-auto mt-4 max-w-md text-center text-ink-muted">
        Ordered without an account? Enter the email you used and your order number, and we&apos;ll email you a private link to the order.
      </p>

      {hydrated && isAuthenticated && (
        <p className="sf-panel mt-8 p-4 text-center text-sm text-ink">
          You&apos;re signed in: orders placed with your account are in{' '}
          <Link href="/account/orders" className="text-jade-800 underline underline-offset-2">
            My orders
          </Link>
          .
        </p>
      )}

      {sent ? (
        <div className="sf-panel mt-8 p-6 text-center sm:p-8" role="status" data-testid="find-order-sent">
          <Mail className="mx-auto h-8 w-8 text-gilt-700" strokeWidth={1.2} aria-hidden="true" />
          <p className="mt-3 text-ink" data-testid="find-order-message">{sent}</p>
          <p className="mt-2 text-sm text-ink-muted">It can take a few minutes. Check your spam folder too.</p>
          <button type="button" onClick={() => setSent(null)} className="sf-link mt-5">
            Try another order
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="sf-panel mt-8 space-y-5 p-6 sm:p-8" noValidate>
          {failure && (
            <p className="border border-ruby/30 bg-ruby/5 p-3 text-sm text-ruby" role="alert">
              {failure}
            </p>
          )}
          <div>
            <label htmlFor="find-email" className="sf-label">
              Email
            </label>
            <input
              id="find-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={!!errors.email}
              className="sf-field"
            />
            {errors.email && <p className="mt-1.5 text-sm text-ruby">{errors.email}</p>}
          </div>
          <div>
            <label htmlFor="find-order-number" className="sf-label">
              Order number
            </label>
            <input
              id="find-order-number"
              value={orderNumber}
              onChange={(e) => setOrderNumber(e.target.value)}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              placeholder="VJ2612…"
              aria-invalid={!!errors.orderNumber}
              className="sf-field"
            />
            {errors.orderNumber ? (
              <p className="mt-1.5 text-sm text-ruby">{errors.orderNumber}</p>
            ) : (
              <p className="mt-1.5 text-sm text-ink-muted">It is in your order confirmation and on the thank-you page.</p>
            )}
          </div>
          <button type="submit" disabled={sending} className="sf-btn sf-btn-jade w-full">
            {sending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Email me the link
          </button>
          <p className="text-center text-sm text-ink-muted">
            Have an account?{' '}
            <Link href="/login?redirect=%2Faccount%2Forders" className="text-jade-800 underline underline-offset-2">
              Sign in to see your orders
            </Link>
          </p>
        </form>
      )}
    </div>
  );
}
