'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Package,
  FolderTree,
  ShoppingCart,
  Users,
  UserCog,
  Warehouse,
  Ticket,
  MessageSquare,
  BarChart3,
  Settings,
  LogOut,
  Store,
  Layers,
  Palette,
  type LucideIcon,
} from 'lucide-react';
import { useAuthStore } from '@/store/auth-store';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';

interface SidebarProps {
  isMobileOpen?: boolean;
  onMobileClose?: () => void;
}

interface NavItem {
  readonly title: string;
  readonly href: string;
  readonly icon: LucideIcon;
  readonly adminOnly?: boolean;
}

/** The sections of the panel, grouped by the job they serve. */
const NAV_GROUPS: ReadonlyArray<{ readonly heading: string; readonly items: readonly NavItem[] }> = [
  {
    heading: 'Overview',
    items: [
      { title: 'Dashboard', href: '/admin', icon: LayoutDashboard },
      { title: 'Analytics', href: '/admin/analytics', icon: BarChart3 },
    ],
  },
  {
    heading: 'Catalogue',
    items: [
      { title: 'Products', href: '/admin/products', icon: Package },
      { title: 'Categories', href: '/admin/categories', icon: FolderTree },
      { title: 'Subcategories', href: '/admin/subcategories', icon: Layers },
      { title: 'Inventory', href: '/admin/inventory', icon: Warehouse },
    ],
  },
  {
    heading: 'Sales',
    items: [
      { title: 'Orders', href: '/admin/orders', icon: ShoppingCart },
      { title: 'Customers', href: '/admin/customers', icon: Users },
      { title: 'Coupons', href: '/admin/coupons', icon: Ticket },
      { title: 'Reviews', href: '/admin/reviews', icon: MessageSquare },
    ],
  },
  {
    heading: 'Shop',
    items: [
      { title: 'CMS', href: '/admin/cms', icon: Palette },
      { title: 'Users & Staff', href: '/admin/users', icon: UserCog, adminOnly: true },
      { title: 'Settings', href: '/admin/settings', icon: Settings, adminOnly: true },
    ],
  },
];

/** Whether `href` is the section the page at `pathname` belongs to. */
function isCurrent(pathname: string, href: string): boolean {
  if (href === '/admin') return pathname === '/admin';
  // Why choose us is edited from the CMS section
  if (href === '/admin/cms' && pathname.startsWith('/admin/why-choose-us')) return true;
  return pathname === href || pathname.startsWith(`${href}/`);
}

function SidebarContent({ onNavigate }: Readonly<{ onNavigate?: () => void }>) {
  const pathname = usePathname();
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const isAdmin = user?.role === 'admin';

  const handleLogout = () => {
    logout();
    router.push('/login');
  };

  return (
    <div className="adm-sidebar">
      <Link href="/admin" className="adm-sidebar-brand" onClick={onNavigate}>
        <span className="adm-wordmark">Vasukriti</span>
        <span className="adm-wordmark-sub">Back office</span>
      </Link>

      <nav className="adm-nav" aria-label="Admin">
        {NAV_GROUPS.map((group) => {
          const items = group.items.filter((item) => !item.adminOnly || isAdmin);
          if (items.length === 0) return null;
          return (
            <div key={group.heading} className="adm-nav-group">
              <p className="adm-nav-heading" aria-hidden="true">
                {group.heading}
              </p>
              <ul>
                {items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        className="adm-nav-link"
                        aria-current={isCurrent(pathname, item.href) ? 'page' : undefined}
                      >
                        <Icon aria-hidden="true" />
                        {item.title}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="adm-sidebar-foot">
        <div className="adm-user">
          <span className="adm-avatar" aria-hidden="true">
            {user?.fullName?.charAt(0).toUpperCase() ?? '·'}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-ivory">{user?.fullName}</p>
            <p className="truncate text-xs text-jade-300">{user?.email}</p>
          </div>
        </div>
        <Link href="/" className="adm-foot-link" onClick={onNavigate}>
          <Store aria-hidden="true" />
          View store
        </Link>
        <button type="button" className="adm-foot-link" onClick={handleLogout}>
          <LogOut aria-hidden="true" />
          Log out
        </button>
      </div>
    </div>
  );
}

export function Sidebar({ isMobileOpen = false, onMobileClose }: SidebarProps) {
  return (
    <>
      {/* Desktop: always in view */}
      <div className="hidden h-dvh w-[248px] flex-shrink-0 lg:block">
        <SidebarContent />
      </div>

      {/* Phone and tablet: a drawer */}
      <Sheet open={isMobileOpen} onOpenChange={(open) => !open && onMobileClose?.()}>
        <SheetContent side="left" className="w-[280px] max-w-[86vw] gap-0 border-0 bg-jade-900 p-0 text-ivory [&>button:last-child]:text-ivory">
          <SheetTitle className="sr-only">Admin menu</SheetTitle>
          <SheetDescription className="sr-only">Sections of the admin panel</SheetDescription>
          <SidebarContent onNavigate={onMobileClose} />
        </SheetContent>
      </Sheet>
    </>
  );
}
