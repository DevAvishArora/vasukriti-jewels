'use client';

import './admin.css';
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Menu } from 'lucide-react';
import { loginUrlFor } from '@/lib/redirect';
import { useAuthStore } from '@/store/auth-store';
import { Sidebar } from '@/components/admin/sidebar';
import { ConfirmProvider } from '@/components/admin/confirm';
import { latoAdmin } from './fonts';

/** Roles that may open the admin panel; the API lets 'staff' do everything except these pages. */
const PANEL_ROLES = new Set(['admin', 'staff']);
const ADMIN_ONLY_PATHS = ['/admin/users', '/admin/settings'];

/**
 * The admin's face, Lato, then a sans ₹ (Lato has none), set on the body (admin.css reads it as
 * --adm-sans) so dialogs, menus and toasts portalled outside the panel use it too.
 */
const [latoFamily, ...latoFallback] = latoAdmin.style.fontFamily.split(',').map((name) => name.trim());
const ADMIN_FONT_RULE = `body:has(.adm){--adm-sans:${[latoFamily, 'var(--font-inter-rupee)', ...latoFallback].join(', ')}}`;

function AdminLoading() {
  return (
    <div className="adm adm-shell items-center justify-center" role="status" aria-label="Loading the admin panel">
      <span className="adm-wordmark text-jade-800">Vasukriti</span>
    </div>
  );
}

export default function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const router = useRouter();
  const pathname = usePathname();
  const [isReady, setIsReady] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);

  useEffect(() => {
    // Wait a tick for Zustand to hydrate from localStorage
    const timer = setTimeout(() => {
      setIsReady(true);

      const currentAuth = useAuthStore.getState();
      const role = currentAuth.user?.role ?? '';
      if (!currentAuth.isAuthenticated) {
        router.replace(loginUrlFor(pathname));
      } else if (!PANEL_ROLES.has(role)) {
        router.replace('/');
      } else if (role !== 'admin' && ADMIN_ONLY_PATHS.some((path) => pathname.startsWith(path))) {
        router.replace('/admin');
      }
    }, 100);

    return () => clearTimeout(timer);
  }, [router, pathname]);

  const role = user?.role ?? '';
  const allowed =
    isAuthenticated &&
    PANEL_ROLES.has(role) &&
    !(role !== 'admin' && ADMIN_ONLY_PATHS.some((path) => pathname.startsWith(path)));

  let body: React.ReactNode = null;
  if (!isReady) {
    body = <AdminLoading />;
  } else if (allowed) {
    body = (
      <ConfirmProvider>
        <div className="adm adm-shell">
          {/* Phone and tablet: a top bar opens the menu */}
          <header className="adm-topbar lg:hidden">
            <button
              type="button"
              className="adm-icon-btn"
              aria-label="Open the admin menu"
              aria-expanded={isMobileSidebarOpen}
              onClick={() => setIsMobileSidebarOpen(true)}
            >
              <Menu className="h-6 w-6" aria-hidden="true" />
            </button>
            <span className="adm-wordmark text-[1.25rem]">Vasukriti</span>
            <span className="adm-wordmark-sub ml-2 !mt-0">Back office</span>
          </header>

          <Sidebar isMobileOpen={isMobileSidebarOpen} onMobileClose={() => setIsMobileSidebarOpen(false)} />

          <main className="adm-main pt-14 lg:pt-0" id="admin-main">
            <div className="adm-content">{children}</div>
          </main>
        </div>
      </ConfirmProvider>
    );
  }

  return (
    <>
      <style>{ADMIN_FONT_RULE}</style>
      {body}
    </>
  );
}
