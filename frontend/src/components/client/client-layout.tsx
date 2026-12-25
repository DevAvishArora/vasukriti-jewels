'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import PromotionalBar, { type PromotionalBarData } from './promotional-bar';
import { LuxuryNavbar } from './layout/luxury-navbar';
import { Footer, MobileNav } from './layout';
import EmailVerificationBanner from './email-verification-banner';
import { useAuthStore } from '@/store/auth-store';
import { PageTransition } from '@/components/emerald/page-transition';
import type { Category } from '@/types';
import { AddedToBag } from './cart/added-to-bag';

interface ClientLayoutProps {
  children: React.ReactNode;
  /**
   * The promotional bar and categories as the server read them (app/(store)/layout.tsx). Left
   * undefined (the root not-found page, or the server could not read them), they load here.
   */
  promoBar?: PromotionalBarData | null;
  categories?: Category[];
  /** Whether cash on delivery is offered (admin Settings); undefined when unknown. */
  codOffered?: boolean;
}

/**
 * The storefront's header, menus and footer. It is rendered once by the store layout and stays
 * mounted while the shopper moves between pages, so none of it loads again on navigation.
 */
/** The categories in the owner's display order (admin), then by name; the API sorts by name. */
function inDisplayOrder(categories: Category[] | undefined): Category[] | undefined {
  return categories && [...categories].sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || a.name.localeCompare(b.name));
}

export function ClientLayout({ children, promoBar, categories: unsorted, codOffered }: ClientLayoutProps) {
  const categories = inDisplayOrder(unsorted);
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
    <div className="min-h-screen flex flex-col bg-ivory">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:bg-jade-800 focus:px-4 focus:py-3 focus:text-ivory sf-caps text-xs"
      >
        Skip to content
      </a>
      <PromotionalBar initialData={promoBar} codOffered={codOffered} />
      <LuxuryNavbar onMobileMenuToggle={() => setIsMobileMenuOpen(true)} categories={categories} />
      {showVerificationBanner && <EmailVerificationBanner />}
      {/* Also the phone's bottom navigation bar, so it is always mounted */}
      <MobileNav isOpen={isMobileMenuOpen} onClose={() => setIsMobileMenuOpen(false)} categories={categories} />
      <main id="main" className="flex-1">
        <PageTransition>{children}</PageTransition>
      </main>
      <Footer categories={categories} />
      <AddedToBag />
    </div>
  );
}
