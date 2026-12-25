'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, Copy, Loader2 } from 'lucide-react';
import { useAuthStore } from '@/store/auth-store';
import { errorMessage, fieldErrors } from '@/lib/api-error';
import { emailProblem } from '@/lib/email';
import { guestLinkPath, guestLinkUrl, type GuestAccess } from '@/lib/guest-order';
import { GoogleSignInButton, isGoogleSignInEnabled } from '@/components/client/google-sign-in';

/**
 * A guest order's private link on the thank-you page (an emerald room): the guest's own copy,
 * shown whether or not the confirmation email could be sent.
 */
export function GuestLinkBox({ access }: { readonly access: GuestAccess }) {
  const [copied, setCopied] = useState(false);
  const url = guestLinkUrl(access);
  const copy = async () => {
    try {
      await globalThis.navigator.clipboard.writeText(url);
      setCopied(true);
      globalThis.setTimeout(() => setCopied(false), 2500);
    } catch {
      // No clipboard (an old browser, or permission refused): the link is on screen to copy by hand
      setCopied(false);
    }
  };
  return (
    <div className="mx-auto mt-8 max-w-xl border border-gilt-500/60 px-4 py-5 text-left sm:px-6" data-testid="guest-order-link">
      <p className="sf-eyebrow">Your private order link</p>
      <p className="mt-2 text-sm leading-relaxed text-jade-200">
        Bookmark or copy it to see your order at any time. Anyone with the link can see the order, so keep it to yourself.
      </p>
      <p className="mt-3 break-all border border-gilt-500/40 bg-jade-900/40 px-3 py-2 font-mono text-xs text-ivory" data-testid="guest-order-link-url">
        {url}
      </p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <Link href={guestLinkPath(access)} className="sf-btn sf-btn-gilt sm:flex-1">
          View your order
        </Link>
        <button type="button" onClick={copy} className="sf-btn sf-btn-line-gilt sm:flex-1">
          {copied ? <Check className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" /> : <Copy className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {copied ? 'Link copied' : ''}
      </p>
    </div>
  );
}

type AccountState = { status: 'form' } | { status: 'created'; verified: boolean; email: string } | { status: 'google' };

/**
 * "Create an account to track orders faster", after a guest order. The order joins the account once
 * the account's email is confirmed (the shop's rule: an order is never attached to an account that
 * has not proved the order's email). Google proves it at once.
 */
export function GuestAccountOffer({ email: orderEmail, name: orderName }: { readonly email: string; readonly name: string }) {
  const { register, googleLogin, isLoading, isAuthenticated } = useAuthStore();
  const [state, setState] = useState<AccountState>({ status: 'form' });
  const [fullName, setFullName] = useState(orderName);
  const [email, setEmail] = useState(orderEmail);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [errorsByField, setErrorsByField] = useState<Record<string, string>>({});

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    const problems: Record<string, string> = {};
    if (fullName.trim().length < 2) problems.fullName = 'Please enter your name';
    const badEmail = emailProblem(email);
    if (badEmail) problems.email = badEmail;
    if (password.length < 8) problems.password = 'Password must be at least 8 characters long';
    else if (password !== confirm) problems.confirmPassword = 'Passwords do not match';
    setErrorsByField(problems);
    if (Object.keys(problems).length > 0) return;
    try {
      await register({ fullName: fullName.trim(), email: email.trim(), password });
      const user = useAuthStore.getState().user;
      setState({ status: 'created', verified: Boolean(user?.isVerified), email: user?.email ?? email.trim() });
    } catch (err) {
      const byField = fieldErrors(err);
      setErrorsByField(byField);
      if (Object.keys(byField).length === 0) setError(errorMessage(err, 'Your account could not be created. Please try again.'));
    }
  };

  const google = async (credential: string) => {
    setError('');
    try {
      await googleLogin(credential);
      setState({ status: 'google' });
    } catch (err) {
      setError(errorMessage(err, 'Google sign-in failed. Please try again.'));
    }
  };

  if (state.status === 'created') {
    return (
      <section className="sf-panel mx-auto mt-10 max-w-xl p-6 sm:p-8" aria-labelledby="guest-account-heading" data-testid="guest-account-done">
        <h2 id="guest-account-heading" className="font-display text-2xl text-jade-800">
          Your account is ready
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-ink">
          {state.verified
            ? `Orders placed with ${state.email} join your account the next time you sign in.`
            : `We've sent a link to ${state.email}. Confirm your email and this order, and any you place as a guest with it, will appear in your account.`}
        </p>
        <Link href="/account/orders" className="sf-btn sf-btn-line mt-5">
          My account
        </Link>
      </section>
    );
  }

  if (state.status === 'google') {
    return (
      <section className="sf-panel mx-auto mt-10 max-w-xl p-6 sm:p-8" aria-labelledby="guest-account-heading" data-testid="guest-account-done">
        <h2 id="guest-account-heading" className="font-display text-2xl text-jade-800">
          You&apos;re signed in
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-ink">Orders placed with your Google email are now in your account.</p>
        <Link href="/account/orders" className="sf-btn sf-btn-jade mt-5">
          My orders
        </Link>
      </section>
    );
  }

  // Already signed in (before this page, or in another tab): nothing to offer
  if (isAuthenticated) return null;

  const field = (name: string) => (errorsByField[name] ? <p className="mt-1.5 text-sm text-ruby" role="alert">{errorsByField[name]}</p> : null);

  return (
    <section className="sf-panel mx-auto mt-10 max-w-xl p-6 sm:p-8" aria-labelledby="guest-account-heading" data-testid="guest-account-offer">
      <h2 id="guest-account-heading" className="font-display text-2xl text-jade-800">
        Create an account to track orders faster
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-muted">
        Set a password and your orders, addresses and wishlist are in one place next time. Optional: your order is placed either way.
      </p>
      {error && (
        <p className="mt-4 border border-ruby/30 bg-ruby/5 p-3 text-sm text-ruby" role="alert">
          {error}
        </p>
      )}
      <form onSubmit={submit} className="mt-6 space-y-5" noValidate>
        <div>
          <label htmlFor="account-name" className="sf-label">
            Full Name
          </label>
          <input id="account-name" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" aria-invalid={!!errorsByField.fullName} className="sf-field" />
          {field('fullName')}
        </div>
        <div>
          <label htmlFor="account-email" className="sf-label">
            Email
          </label>
          <input id="account-email" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" aria-invalid={!!errorsByField.email} className="sf-field" />
          {field('email')}
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="account-password" className="sf-label">
              Password
            </label>
            <input id="account-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" aria-invalid={!!errorsByField.password} className="sf-field" />
            {field('password')}
          </div>
          <div>
            <label htmlFor="account-confirm" className="sf-label">
              Confirm Password
            </label>
            <input id="account-confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" aria-invalid={!!errorsByField.confirmPassword} className="sf-field" />
            {field('confirmPassword')}
          </div>
        </div>
        <p className="text-xs text-ink-muted">At least 8 characters. Common passwords are refused.</p>
        <button type="submit" disabled={isLoading} className="sf-btn sf-btn-jade w-full">
          {isLoading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Create account
        </button>
      </form>
      {isGoogleSignInEnabled && (
        <div className="mt-4">
          <GoogleSignInButton context="signup" onCredential={google} onError={setError} />
        </div>
      )}
    </section>
  );
}
