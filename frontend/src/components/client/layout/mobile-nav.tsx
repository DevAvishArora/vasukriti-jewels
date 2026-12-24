'use client';

import { useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { Home, Gem, User } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Category } from '@/types';

const MobileMenu = dynamic(() => import('./mobile-menu').then((mod) => mod.MobileMenu));

export interface MobileNavProps {
  isOpen: boolean;
  onClose: () => void;
  /** The shop's categories (from the API), for the slide-out menu. */
  categories?: Category[];
}

const tab = 'flex flex-1 flex-col items-center justify-center gap-1 h-full font-label text-[0.625rem] tracking-[0.18em] uppercase transition-colors';

export function MobileNav({ isOpen, onClose, categories }: MobileNavProps) {
  const pathname = usePathname();
  // The menu closes when the page changes: ClientLayout does it, because the layout (and this
  // menu) stay mounted across pages
  const [menuUsed, setMenuUsed] = useState(false);
  if (isOpen && !menuUsed) setMenuUsed(true);

  // Checkout keeps the whole screen for its form: no bar over its fields
  const hideBar = pathname === '/checkout';
  const active = (match: boolean) => (match ? 'text-jade-800' : 'text-ink-muted hover:text-jade-800');

  return (
    <>
      {/* Slide-out menu: mounted from its first opening on (it can then animate) */}
      {(menuUsed || isOpen) && <MobileMenu isOpen={isOpen} onClose={onClose} categories={categories} />}

      {/* Bottom bar, always there on a phone */}
      <div className={`${hideBar ? 'hidden' : 'lg:hidden'} fixed bottom-0 left-0 right-0 z-50 bg-ivory/95 backdrop-blur-[6px] border-t border-gilt-500/60 pb-[env(safe-area-inset-bottom)]`}>
        <nav aria-label="Quick links" className="flex items-stretch h-16">
          <Link href="/" className={cn(tab, active(pathname === '/'))} aria-current={pathname === '/' ? 'page' : undefined}>
            <Home className="h-5 w-5" strokeWidth={1.4} aria-hidden="true" />
            <span>Home</span>
          </Link>
          <Link href="/shop" className={cn(tab, active(pathname === '/shop'))} aria-current={pathname === '/shop' ? 'page' : undefined}>
            <Gem className="h-5 w-5" strokeWidth={1.4} aria-hidden="true" />
            <span>Shop</span>
          </Link>
          <Link
            href="/account"
            className={cn(tab, active(!!pathname?.startsWith('/account')))}
            aria-current={pathname?.startsWith('/account') ? 'page' : undefined}
          >
            <User className="h-5 w-5" strokeWidth={1.4} aria-hidden="true" />
            <span>Account</span>
          </Link>
        </nav>
      </div>
    </>
  );
}
