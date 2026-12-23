'use client';

import { useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { Home, ShoppingBag, User } from 'lucide-react';
import { cn } from '@/lib/utils';

const MobileMenu = dynamic(() => import('./mobile-menu').then((mod) => mod.MobileMenu));

export interface MobileNavProps {
  isOpen: boolean;
  onClose: () => void;
}

export function MobileNav({ isOpen, onClose }: MobileNavProps) {
  const pathname = usePathname();
  // The menu closes when the page changes: ClientLayout does it, because the layout (and this
  // menu) stay mounted across pages
  const [menuUsed, setMenuUsed] = useState(false);
  if (isOpen && !menuUsed) setMenuUsed(true);

  return (
    <>
      {/* Hamburger Menu Drawer: mounted from its first opening on (it can then animate) */}
      {(menuUsed || isOpen) && <MobileMenu isOpen={isOpen} onClose={onClose} />}

      {/* Bottom Navigation Bar - Always visible on mobile */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-50 bg-white border-t shadow-lg">
        <nav className="flex items-center justify-around h-16">
          <Link
            href="/"
            className={cn(
              'flex flex-col items-center justify-center gap-1 px-4 py-2 text-xs font-medium transition-colors',
              pathname === '/'
                ? 'text-amber-700'
                : 'text-gray-600 hover:text-amber-600'
            )}
          >
            <Home className="h-5 w-5" />
            <span>Home</span>
          </Link>
          <Link
            href="/shop"
            className={cn(
              'flex flex-col items-center justify-center gap-1 px-4 py-2 text-xs font-medium transition-colors',
              pathname === '/shop'
                ? 'text-amber-700'
                : 'text-gray-600 hover:text-amber-600'
            )}
          >
            <ShoppingBag className="h-5 w-5" />
            <span>Shop</span>
          </Link>
          <Link
            href="/account"
            className={cn(
              'flex flex-col items-center justify-center gap-1 px-4 py-2 text-xs font-medium transition-colors',
              pathname?.startsWith('/account')
                ? 'text-amber-700'
                : 'text-gray-600 hover:text-amber-600'
            )}
          >
            <User className="h-5 w-5" />
            <span>Account</span>
          </Link>
        </nav>
      </div>
    </>
  );
}
