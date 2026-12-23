import { useSyncExternalStore } from 'react';
import { safePath } from './safe-path';

/**
 * The ?redirect target of the current URL, if it is a path on this site; otherwise `fallback`.
 * Only paths starting with a single '/' are accepted, so a link cannot send a shopper elsewhere
 * after login ('//evil.example', 'https://…' and control-character tricks are refused: see safe-path.ts).
 */
export function redirectTarget(fallback = '/'): string {
  if (globalThis.window === undefined) return fallback;
  const value = new URLSearchParams(globalThis.window.location.search).get('redirect');
  return safePath(value, globalThis.window.location.origin) ?? fallback;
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
