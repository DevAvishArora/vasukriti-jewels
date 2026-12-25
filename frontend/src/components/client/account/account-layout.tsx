'use client';

import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  User,
  Package,
  Heart,
  MapPin,
  LogOut,
  Shield,
} from 'lucide-react';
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
    short: 'Profile',
    href: '/account/profile',
    icon: User,
  },
  {
    label: 'My Orders',
    short: 'Orders',
    href: '/account/orders',
    icon: Package,
  },
  {
    label: 'Wishlist',
    short: 'Wishlist',
    href: '/account/wishlist',
    icon: Heart,
  },
  {
    label: 'Addresses',
    short: 'Addresses',
    href: '/account/addresses',
    icon: MapPin,
  },
  {
    label: 'Change Password',
    short: 'Password',
    href: '/account/password',
    icon: Shield,
  },
];

function AccountShell({ children }: { readonly children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuthStore();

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

  const firstName = user?.fullName?.split(' ')[0];

  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-24 pt-6 sm:px-6 sm:pt-10 lg:px-16 lg:pt-14">
      <header className="mb-6 text-center sm:mb-10 lg:mb-14">
        <h1 className="font-display font-normal text-jade-800 sf-page-title">My Account</h1>
        <div className="sf-ornament mt-3 sm:mt-5" aria-hidden="true">
          <i />
        </div>
        <p className="mt-3 text-ink-muted sm:mt-4">{firstName ? `Welcome back, ${firstName}` : 'Your orders, addresses and details'}</p>
      </header>

      {/* Phones and tablets: the sections as a row of tabs under the title (it scrolls sideways
          when it does not fit), instead of a menu button floating over the page */}
      <nav aria-label="My account" className="-mx-4 mb-6 border-y border-rule bg-paper sm:-mx-6 lg:hidden">
        <ul className="flex snap-x overflow-x-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {navItems.map((item) => {
            const isActive = pathname === item.href || !!pathname?.startsWith(item.href + '/');
            return (
              <li key={item.href} className="shrink-0 snap-start">
                <Link
                  href={item.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex min-h-12 items-center border-b-2 px-3 font-label text-xs uppercase tracking-[0.14em] transition-colors ${
                    isActive ? 'border-gilt-500 text-jade-800' : 'border-transparent text-ink-muted hover:text-jade-800'
                  }`}
                >
                  {item.short}
                </Link>
              </li>
            );
          })}
          {user && (
            <li className="shrink-0">
              <button type="button" onClick={handleLogout} className="flex min-h-12 items-center px-3 font-label text-xs uppercase tracking-[0.14em] text-ruby">
                Logout
              </button>
            </li>
          )}
        </ul>
      </nav>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-14">
        <aside className="hidden lg:block">
          <div className="sf-panel p-5 lg:sticky lg:top-8">{navigation()}</div>
        </aside>

        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
