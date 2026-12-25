'use client';

import Link from 'next/link';
import { ArrowRight, Lock, Truck } from 'lucide-react';
import { GoogleSignInButton, isGoogleSignInEnabled } from '@/components/client/google-sign-in';
import { loginUrlFor } from '@/lib/redirect';

interface CheckoutStartProps {
  /** The shopper chose to check out without an account. */
  readonly onGuest: () => void;
  /** A Google credential to sign in with; the checkout carries on signed in. */
  readonly onGoogle: (credential: string) => Promise<void> | void;
  readonly onGoogleError: (message: string) => void;
}

/**
 * Where a signed-out shopper starts the checkout. Forced account creation is one of the most common
 * reasons people abandon a checkout (Baymard Institute), so "Continue as guest" is the first and
 * strongest choice; returning customers sign in (or use Google) and come straight back here.
 */
export function CheckoutStart({ onGuest, onGoogle, onGoogleError }: CheckoutStartProps) {
  return (
    <section aria-labelledby="checkout-start-heading" className="mx-auto mt-6 max-w-3xl sm:mt-10">
      <h2 id="checkout-start-heading" className="text-center font-display text-[1.6rem] leading-tight text-jade-800 sm:text-[1.9rem]">
        How would you like to check out?
      </h2>
      <div className="mt-7 grid gap-4 md:grid-cols-[1.15fr_1fr] md:gap-6">
        <div className="sf-panel flex flex-col p-5 sm:p-7" data-testid="checkout-guest-option">
          <h3 className="font-display text-xl text-jade-800">New here, or in a hurry?</h3>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            No account needed. We&apos;ll email your order details and a private link to follow your order. You can create an account afterwards.
          </p>
          <button type="button" onClick={onGuest} className="sf-btn sf-btn-jade mt-6 w-full">
            Continue as guest
            <ArrowRight className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
          </button>
          <ul className="mt-5 space-y-2 text-sm text-ink-muted">
            <li className="flex items-center gap-2.5">
              <Truck className="h-4 w-4 shrink-0 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
              Cash on delivery or online payment
            </li>
            <li className="flex items-center gap-2.5">
              <Lock className="h-4 w-4 shrink-0 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
              Secure checkout
            </li>
          </ul>
        </div>
        <div className="sf-panel flex flex-col p-5 sm:p-7">
          <h3 className="font-display text-xl text-jade-800">Shopped with us before?</h3>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">Sign in to use your saved addresses and see this order in your account.</p>
          <Link href={loginUrlFor('/checkout')} className="sf-btn sf-btn-line mt-6 w-full">
            Sign in
          </Link>
          {isGoogleSignInEnabled && (
            <div className="mt-3">
              <GoogleSignInButton context="signin" onCredential={onGoogle} onError={onGoogleError} />
            </div>
          )}
          <p className="mt-auto pt-5 text-sm text-ink-muted">
            New to Vasukriti?{' '}
            <Link href={`/register?redirect=${encodeURIComponent('/checkout')}`} className="text-jade-800 underline underline-offset-2">
              Create an account
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
