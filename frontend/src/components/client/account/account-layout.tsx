'use client';

import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { m } from 'framer-motion';
import {
  User,
  Package,
  Heart,
  MapPin,
  LogOut,
  Menu,
  X,
  Shield,
} from 'lucide-react';
import { useState } from 'react';
import { useAuthStore } from '@/store/auth-store';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { useRequireAuth } from '@/hooks/use-require-auth';

interface AccountLayoutProps {
  readonly children: React.ReactNode;
  /** Pages a guest may use too (the wishlist is kept in the browser) pass false. */
  readonly requireAuth?: boolean;
}

/** Sends a guest to the login page and shows a spinner instead of the account page meanwhile. */
function GuardedAccountLayout({ children }: { readonly children: React.ReactNode }) {
  const { ready } = useRequireAuth();
  if (!ready) {
    return (
      <>
        <div className="flex items-center justify-center py-24" aria-busy="true">
          <Loader2 className="h-8 w-8 animate-spin text-gilt-700" aria-label="Loading your account" />
        </div>
      </>
    );
  }
  return <AccountShell>{children}</AccountShell>;
}

export function AccountLayout({ children, requireAuth = true }: AccountLayoutProps) {
  if (requireAuth) return <GuardedAccountLayout>{children}</GuardedAccountLayout>;
  return <AccountShell>{children}</AccountShell>;
}

const navItems = [
  {
    label: 'My Profile',
    href: '/account/profile',
    icon: User,
  },
  {
    label: 'My Orders',
    href: '/account/orders',
    icon: Package,
  },
  {
    label: 'Wishlist',
    href: '/account/wishlist',
    icon: Heart,
  },
  {
    label: 'Addresses',
    href: '/account/addresses',
    icon: MapPin,
  },
  {
    label: 'Change Password',
    href: '/account/password',
    icon: Shield,
  },
];

function AccountShell({ children }: { readonly children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuthStore();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleLogout = () => {
    logout();
    toast.success('Logged out successfully');
    router.push('/');
  };

  const initial = user?.fullName?.charAt(0).toUpperCase();
  const linkClass = (active: boolean) =>
    `flex items-center gap-3 border-l-2 px-4 py-3 text-[0.95rem] transition-colors ${
      active ? 'border-gilt-500 bg-ivory text-jade-800' : 'border-transparent text-ink hover:bg-ivory hover:text-jade-800'
    }`;

  const navigation = (onNavigate?: () => void) => (
    <>
      {user && (
        <div className="mb-5 flex items-center gap-3 border-b border-rule pb-5">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-gilt-500 font-display text-xl text-jade-800">
            {initial}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-display text-lg text-jade-800">{user.fullName}</span>
            <span className="block truncate text-xs text-ink-muted">{user.email}</span>
          </span>
        </div>
      )}
      <nav aria-label="My account" className="space-y-0.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href || !!pathname?.startsWith(item.href + '/');
          return (
            <Link key={item.href} href={item.href} onClick={onNavigate} className={linkClass(isActive)} aria-current={isActive ? 'page' : undefined}>
              <Icon className="h-[18px] w-[18px] text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          );
        })}
        {user && (
          <button
            onClick={() => {
              onNavigate?.();
              handleLogout();
            }}
            className="flex w-full items-center gap-3 border-l-2 border-transparent px-4 py-3 text-[0.95rem] text-ruby transition-colors hover:bg-ruby/5"
          >
            <LogOut className="h-[18px] w-[18px]" strokeWidth={1.4} aria-hidden="true" />
            <span>Logout</span>
          </button>
        )}
      </nav>
    </>
  );

  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-24 pt-10 sm:px-6 lg:px-16 lg:pt-14">
      <header className="mb-10 text-center lg:mb-14">
        <h1 className="font-display font-normal text-jade-800 sf-page-title">My Account</h1>
        <div className="sf-ornament mt-5" aria-hidden="true">
          <i />
        </div>
        <p className="mt-4 text-ink-muted">Manage your account, orders, and preferences</p>
      </header>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-14">
        <aside className="hidden lg:block">
          <div className="sf-panel p-5 lg:sticky lg:top-8">{navigation()}</div>
        </aside>

        {/* Phone: the menu button sits above the bottom navigation (h-16), not on its Account tab */}
        <div className="fixed bottom-20 right-4 z-50 lg:hidden">
          <button
            type="button"
            aria-label={mobileMenuOpen ? 'Close account menu' : 'Account menu'}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="flex h-14 w-14 items-center justify-center rounded-full border border-gilt-500 bg-jade-800 text-gilt-300 shadow-[0_12px_28px_-14px_rgb(6_28_21/0.8)]"
          >
            {mobileMenuOpen ? <X className="h-6 w-6" strokeWidth={1.4} aria-hidden="true" /> : <Menu className="h-6 w-6" strokeWidth={1.4} aria-hidden="true" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="fixed inset-0 z-40 bg-jade-950/55 lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          >
            <m.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="absolute bottom-0 right-0 top-0 w-[85%] max-w-xs overflow-y-auto bg-paper p-6 pb-28"
              onClick={(e) => e.stopPropagation()}
            >
              {navigation(() => setMobileMenuOpen(false))}
            </m.div>
          </m.div>
        )}

        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
