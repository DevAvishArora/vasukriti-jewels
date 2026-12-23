import { useSyncExternalStore } from 'react';

/**
 * The ?redirect target of the current URL, if it is a path on this site; otherwise `fallback`.
 * Only paths starting with a single '/' are accepted, so a link cannot send a shopper elsewhere
 * after login ('//evil.example' and 'https://…' are refused).
 */
export function redirectTarget(fallback = '/'): string {
  if (globalThis.window === undefined) return fallback;
  const value = new URLSearchParams(globalThis.window.location.search).get('redirect');
  return safePath(value) ?? fallback;
}

export function safePath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
  return value;
}

/** The login URL that brings the shopper back to `path` afterwards. */
export function loginUrlFor(path: string): string {
  return `/login?redirect=${encodeURIComponent(path)}`;
}

const noSubscription = () => () => {};

/** The current URL's query string ('?redirect=…'), '' during server rendering and hydration. */
export function useLocationSearch(): string {
  return useSyncExternalStore(
    noSubscription,
    () => globalThis.window.location.search,
    () => ''
  );
}
