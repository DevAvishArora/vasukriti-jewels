'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/auth-store';
import { loginUrlFor } from '@/lib/redirect';

const noSubscription = () => () => {};

/** False during server rendering and hydration, true once running in the browser. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false
  );
}

/**
 * Sends a logged-out visitor to the login page, which brings them back here afterwards.
 * `ready` is true only once the page is hydrated and the visitor is logged in: render nothing
 * that needs the account (or calls an authenticated API) before it is.
 */
export function useRequireAuth() {
  const router = useRouter();
  const pathname = usePathname();
  const hydrated = useHydrated();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);

  useEffect(() => {
    if (hydrated && !isAuthenticated) {
      router.replace(loginUrlFor(`${pathname}${globalThis.window.location.search}`));
    }
  }, [hydrated, isAuthenticated, pathname, router]);

  return { ready: hydrated && isAuthenticated, user };
}
