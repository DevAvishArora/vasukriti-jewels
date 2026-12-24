'use client';

import { useRef } from 'react';
import Link from 'next/link';
import { BACKDROP_MOTION, PANEL_MOTION } from './overlay-motion';
import { useContinueEntry } from './lazy-overlay';
import { returnFocusTarget } from './overlay-shells';
import { useAuthStore } from '@/store/auth-store';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Heart, User, Package, MapPin, Settings, LogOut, ChevronRight, LayoutDashboard } from 'lucide-react';
import type { MobileNavProps } from './mobile-nav';

const ICON = { strokeWidth: 1.4, 'aria-hidden': true, className: 'h-[18px] w-[18px] text-gilt-700' } as const;

/**
 * The phone's slide-out menu. MobileNav loads it the first time the menu is opened, so its code
 * (and the dialog library under the sheet) is not part of any page's first download. The
 * categories are the shop's own, from the API.
 */
export function MobileMenu({ isOpen, onClose, categories = [], fromShell = false }: MobileNavProps & { readonly fromShell?: boolean }) {
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const panelRef = useContinueEntry(fromShell);
  const { user, isAuthenticated, logout } = useAuthStore();

  const handleLogout = () => {
    logout();
    onClose();
  };

  const shopLinks = [
    { name: 'All Products', href: '/shop' },
    ...categories.filter((c) => c.isActive !== false).map((c) => ({ name: c.name, href: `/shop?category=${c.slug}` })),
  ];

  const row = 'flex items-center justify-between py-3 border-b border-rule/70 font-display text-[1.15rem] text-jade-800';
  const accountRow = 'flex min-h-11 items-center gap-3 py-2.5 text-[0.95rem] text-ink';

  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent
        side="left"
        ref={panelRef}
        className={`sf w-[86%] max-w-sm p-0 gap-0 bg-ivory border-r-0 ${PANEL_MOTION}`}
        overlayClassName={BACKDROP_MOTION}
        // Opened from state, not a Radix trigger: remember what had focus and give it back on close
        onOpenAutoFocus={() => {
          returnFocusRef.current = returnFocusTarget(document.activeElement);
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current?.focus();
        }}
      >
        <SheetHeader className="sf-jade on-jade px-6 pt-7 pb-6 text-left">
          <SheetTitle className="font-display text-[1.9rem] font-medium leading-none text-gilt-300">Vasukriti</SheetTitle>
          <SheetDescription className="sf-caps text-[0.6rem] tracking-[0.5em] text-gilt-500">Jewels</SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 pb-8">
          {isAuthenticated && user ? (
            <div className="flex items-center gap-3 py-5 border-b border-rule">
              <span className="flex h-11 w-11 items-center justify-center rounded-full border border-gilt-500 font-display text-lg text-jade-800">
                {user.fullName.charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0">
                <span className="block font-display text-lg text-jade-800 truncate">{user.fullName}</span>
                <span className="block text-sm text-ink-muted truncate">{user.email}</span>
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 py-5">
              <Link href="/login" className="sf-btn sf-btn-line sf-btn-sm" onClick={onClose}>
                Login
              </Link>
              <Link href="/register" className="sf-btn sf-btn-jade sf-btn-sm" onClick={onClose}>
                Sign Up
              </Link>
            </div>
          )}

          <h3 className="sf-eyebrow mt-4 mb-1">Shop by category</h3>
          <nav aria-label="Shop by category">
            {shopLinks.map((link) => (
              <Link key={link.href} href={link.href} className={row} onClick={onClose}>
                <span>{link.name}</span>
                <ChevronRight className="h-4 w-4 text-gilt-500" strokeWidth={1.4} aria-hidden="true" />
              </Link>
            ))}
            <Link href="/shop?minPrice=0&maxPrice=1000" className={row} onClick={onClose}>
              <span>Gifts under ₹1,000</span>
              <ChevronRight className="h-4 w-4 text-gilt-500" strokeWidth={1.4} aria-hidden="true" />
            </Link>
          </nav>

          {isAuthenticated && user && (
            <>
              <h3 className="sf-eyebrow mt-8 mb-2">My account</h3>
              <nav aria-label="My account">
                <Link href="/account" className={accountRow} onClick={onClose}>
                  <User {...ICON} />
                  Profile
                </Link>
                <Link href="/account/orders" className={accountRow} onClick={onClose}>
                  <Package {...ICON} />
                  My Orders
                </Link>
                <Link href="/account/wishlist" className={accountRow} onClick={onClose}>
                  <Heart {...ICON} />
                  Wishlist
                </Link>
                <Link href="/account/addresses" className={accountRow} onClick={onClose}>
                  <MapPin {...ICON} />
                  Addresses
                </Link>
                <Link href="/account/profile" className={accountRow} onClick={onClose}>
                  <Settings {...ICON} />
                  Settings
                </Link>
                {user.role === 'admin' && (
                  <Link href="/admin" className={accountRow} onClick={onClose}>
                    <LayoutDashboard {...ICON} />
                    Admin Dashboard
                  </Link>
                )}
              </nav>
            </>
          )}

          <h3 className="sf-eyebrow mt-8 mb-2">Help</h3>
          <nav aria-label="Help">
            <Link href="/about" className={accountRow} onClick={onClose}>
              About Us
            </Link>
            <Link href="/contact" className={accountRow} onClick={onClose}>
              Contact Us
            </Link>
            <Link href="/faq" className={accountRow} onClick={onClose}>
              FAQs
            </Link>
          </nav>

          {isAuthenticated && (
            <button onClick={handleLogout} className="sf-btn sf-btn-line sf-btn-sm w-full mt-8">
              <LogOut className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
              Logout
            </button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
