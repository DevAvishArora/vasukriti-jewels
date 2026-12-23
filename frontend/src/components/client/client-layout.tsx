'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import PromotionalBar, { type PromotionalBarData } from './promotional-bar';
import { LuxuryNavbar } from './layout/luxury-navbar';
import { Footer, MobileNav } from './layout';
import EmailVerificationBanner from './email-verification-banner';
import { useAuthStore } from '@/store/auth-store';
import type { Category } from '@/types';

interface ClientLayoutProps {
  children: React.ReactNode;
  /**
   * The promotional bar and categories as the server read them (app/(store)/layout.tsx). Left
   * undefined (the root not-found page, or the server could not read them), they load here.
   */
  promoBar?: PromotionalBarData | null;
  categories?: Category[];
}

/**
 * The storefront's header, menus and footer. It is rendered once by the store layout and stays
 * mounted while the shopper moves between pages, so none of it loads again on navigation.
 */
export function ClientLayout({ children, promoBar, categories }: ClientLayoutProps) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  // The layout stays mounted across pages: the phone menu closes when the page changes
  const pathname = usePathname();
  const [menuPath, setMenuPath] = useState(pathname);
  if (pathname !== menuPath) {
    setMenuPath(pathname);
    setIsMobileMenuOpen(false);
  }
  const { user, isAuthenticated } = useAuthStore();

  // Show verification banner if user is logged in but not verified
  const showVerificationBanner = isAuthenticated && user && !user.isVerified;

  return (
    <div className="min-h-screen flex flex-col bg-white">
      <PromotionalBar initialData={promoBar} />
      <LuxuryNavbar onMobileMenuToggle={() => setIsMobileMenuOpen(true)} categories={categories} />
      {showVerificationBanner && <EmailVerificationBanner />}
      {/* Also the phone's bottom navigation bar, so it is always mounted */}
      <MobileNav
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
      />
      <main className="flex-1">{children}</main>
      <Footer />
    </div>
  );
}
