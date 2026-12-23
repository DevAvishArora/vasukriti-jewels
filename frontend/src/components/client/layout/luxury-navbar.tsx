'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { m, AnimatePresence } from 'framer-motion';
import { useAuthStore } from '@/store/auth-store';
import { useCartStore } from '@/store/cart-store';
import { useWishlistStore } from '@/store/wishlist-store';
import {
  Search,
  ShoppingCart,
  Heart,
  User,
  LogOut,
  Package,
  Settings,
  ChevronDown,
  Menu,
} from 'lucide-react';
import { navbarVariants } from '@/lib/animations';
import dynamic from 'next/dynamic';
import type { Category } from '@/types';

// The Shop menu, cart drawer and search dialog are loaded the first time they are opened: none
// of them is visible when a page loads, so their code is not part of its first download
const MegaMenu = dynamic(() => import('./mega-menu').then((mod) => mod.MegaMenu));
const CartDrawer = dynamic(() => import('@/components/client/cart/cart-drawer').then((mod) => mod.CartDrawer));
const SearchDialog = dynamic(() => import('@/components/client/search/search-dialog').then((mod) => mod.SearchDialog));

interface LuxuryNavbarProps {
  onMobileMenuToggle?: () => void;
  /** The categories the page came with, for the Shop menu; undefined when they load on opening. */
  categories?: Category[];
}

/** True from the first render where `value` is true on. */
function useLatch(value: boolean): boolean {
  const [latched, setLatched] = useState(value);
  if (value && !latched) setLatched(true);
  return latched || value;
}

export function LuxuryNavbar({ onMobileMenuToggle, categories }: LuxuryNavbarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, isAuthenticated, logout } = useAuthStore();
  const { items: cartItems } = useCartStore();
  const { items: wishlistItems } = useWishlistStore();
  
  const [scrolled, setScrolled] = useState(false);
  const [shopMenuOpen, setShopMenuOpen] = useState(false);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  // Whether the cart drawer and search dialog have been opened yet (see the dynamic imports)
  const cartDrawerUsed = useLatch(cartDrawerOpen);
  const searchUsed = useLatch(searchOpen);

  // The header stays mounted across pages (it lives in the store layout), so whatever it had
  // open closes when the page changes, as it did when every page mounted its own header
  const [shownPath, setShownPath] = useState(pathname);
  if (pathname !== shownPath) {
    setShownPath(pathname);
    setShopMenuOpen(false);
    setCartDrawerOpen(false);
    setShowProfileMenu(false);
    setSearchOpen(false);
  }

  const cartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const wishlistCount = wishlistItems.length;

  // Detect scroll
  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 50);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Check if on hero page
  const isOnHeroPage = pathname === '/';

  const handleLogout = () => {
    logout();
    setShowProfileMenu(false);
    router.push('/');
  };

  return (
    <>
      <m.header
        className="sticky top-0 left-0 right-0 z-50 border-b transition-all duration-elegant"
        initial={false}
        animate={scrolled || !isOnHeroPage ? 'solid' : 'transparent'}
        variants={navbarVariants}
      >
        <div className="container mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex h-16 sm:h-20 items-center justify-between">
            {/* Mobile Menu Button */}
            <button
              onClick={onMobileMenuToggle}
              className="lg:hidden p-2 hover:bg-gray-100 rounded-md transition-colors flex-shrink-0"
              aria-label="Open menu"
            >
              <Menu className="h-6 w-6 text-gray-900" />
            </button>

            {/* Left Navigation */}
            <nav className="hidden lg:flex items-center gap-8">
              <Link
                href="/"
                className="text-sm font-medium text-neutral-700 hover:text-neutral-900 transition-colors uppercase tracking-wider"
              >
                Home
              </Link>
              
              <button
                className="relative flex items-center gap-1 text-sm font-medium text-neutral-700 hover:text-neutral-900 transition-colors uppercase tracking-wider"
                onMouseEnter={() => setShopMenuOpen(true)}
              >
                Shop
                <ChevronDown className={`h-4 w-4 transition-transform ${shopMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              <div className="relative group">
                <button className="flex items-center gap-1 text-sm font-medium text-neutral-700 hover:text-neutral-900 transition-colors uppercase tracking-wider">
                  Pages
                  <ChevronDown className="h-4 w-4 transition-transform group-hover:rotate-180" />
                </button>
                
                {/* Simple Dropdown */}
                <div className="absolute left-0 top-full pt-4 opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-300">
                  <m.div 
                    className="glass rounded-luxury shadow-elegant py-3 px-2 min-w-[160px]"
                    initial={{ y: -10, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ duration: 0.3 }}
                  >
                    <Link href="/about" className="block px-4 py-2 text-sm text-charcoal-800 hover:text-champagne-600 hover:bg-champagne-50 rounded-soft transition-elegant">
                      About Us
                    </Link>
                    <Link href="/faq" className="block px-4 py-2 text-sm text-charcoal-800 hover:text-champagne-600 hover:bg-champagne-50 rounded-soft transition-elegant">
                      FAQ
                    </Link>
                  </m.div>
                </div>
              </div>

              <Link
                href="/contact"
                className="text-sm font-medium text-neutral-700 hover:text-neutral-900 transition-colors uppercase tracking-wider"
              >
                Contact
              </Link>
            </nav>

            {/* Center Logo */}
            <Link href="/" className="absolute left-1/2 -translate-x-1/2 group">
              <m.h1 
                className="font-display text-xl sm:text-2xl lg:text-3xl font-light text-gray-900 uppercase tracking-widest"
                whileHover={{ opacity: 0.7 }}
                transition={{ duration: 0.2 }}
              >
                Vasukriti
              </m.h1>
            </Link>

            {/* Right Actions */}
            <div className="flex items-center gap-2 sm:gap-4 lg:gap-6">              {/* Search */}
              <button
                onClick={() => setSearchOpen(true)}
                className="p-2 hover:opacity-60 transition-opacity touch-target"
                aria-label="Search"
              >
                <Search className="h-5 w-5 text-gray-900" />
              </button>

              {/* Wishlist - Hidden on mobile */}
              <Link
                href="/account/wishlist"
                className="hidden sm:flex relative p-2 hover:opacity-60 transition-opacity touch-target"
                aria-label="Wishlist"
              >
                <Heart className="h-5 w-5 text-gray-900" />
                {wishlistCount > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-[11px] font-bold text-white z-10 border border-white">
                    {wishlistCount}
                  </span>
                )}
              </Link>

              {/* Cart */}
              <button
                onClick={() => setCartDrawerOpen(true)}
                className="relative p-2 hover:opacity-60 transition-opacity touch-target"
                // The visible count is part of the name (WCAG label-in-name)
                aria-label={cartCount > 0 ? `Cart, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}` : 'Cart'}
              >
                <ShoppingCart className="h-5 w-5 text-gray-900" />
                {cartCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-neutral-900 text-[10px] font-bold text-white">
                    {cartCount}
                  </span>
                )}
              </button>

              {/* Profile/Auth - Hidden on mobile */}
              {isAuthenticated ? (
                <div className="relative hidden lg:block">
                  <button
                    onClick={() => setShowProfileMenu(!showProfileMenu)}
                    className="flex items-center gap-2 px-3 py-2 hover:bg-gray-100 rounded-full transition-colors"
                    // The visible first name is part of the name (WCAG label-in-name)
                    aria-label={`${user?.fullName.split(' ')[0] ?? ''} profile menu`.trim()}
                  >
                    <User className="h-5 w-5 text-gray-900" />
                    <span className="hidden md:block text-sm font-medium text-gray-900">
                      {user?.fullName.split(' ')[0]}
                    </span>
                    <ChevronDown className={`h-4 w-4 text-gray-900 transition-transform hidden md:block ${showProfileMenu ? 'rotate-180' : ''}`} />
                  </button>

                  <AnimatePresence>
                    {showProfileMenu && (
                      <>
                        <button
                          type="button"
                          className="fixed inset-0 z-30" 
                          onClick={() => setShowProfileMenu(false)}
                          onKeyDown={(e) => e.key === 'Escape' && setShowProfileMenu(false)}
                          aria-label="Close menu"
                        />
                        <m.div
                          initial={{ opacity: 0, y: -10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -10 }}
                          className="absolute right-0 top-full mt-4 z-40 glass rounded-luxury shadow-elegant py-3 px-2 min-w-[200px]"
                        >
                          <div className="px-4 py-3 border-b border-champagne-200">
                            <p className="text-sm font-medium text-charcoal-900">{user?.fullName}</p>
                            <p className="text-xs text-charcoal-600">{user?.email}</p>
                          </div>
                          
                          <Link
                            href="/account/orders"
                            className="flex items-center gap-3 px-4 py-2 text-sm text-charcoal-800 hover:bg-champagne-50 rounded-soft transition-elegant"
                            onClick={() => setShowProfileMenu(false)}
                          >
                            <Package className="h-4 w-4" />
                            My Orders
                          </Link>
                          
                          <Link
                            href="/account/profile"
                            className="flex items-center gap-3 px-4 py-2 text-sm text-charcoal-800 hover:bg-champagne-50 rounded-soft transition-elegant"
                            onClick={() => setShowProfileMenu(false)}
                          >
                            <Settings className="h-4 w-4" />
                            Settings
                          </Link>
                          
                          {user?.role === 'admin' && (
                            <Link
                              href="/admin"
                              className="flex items-center gap-3 px-4 py-2 text-sm text-emerald-600 hover:bg-emerald-50 rounded-soft transition-elegant"
                              onClick={() => setShowProfileMenu(false)}
                            >
                              <Settings className="h-4 w-4" />
                              Admin Panel
                            </Link>
                          )}
                          
                          <div className="border-t border-champagne-200 mt-2 pt-2">
                            <button
                              onClick={handleLogout}
                              className="flex w-full items-center gap-3 px-4 py-2 text-sm text-maroon-600 hover:bg-maroon-50 rounded-soft transition-elegant"
                            >
                              <LogOut className="h-4 w-4" />
                              Logout
                            </button>
                          </div>
                        </m.div>
                      </>
                    )}
                  </AnimatePresence>
                </div>
              ) : (
                <Link
                  href="/login"
                  className="hidden lg:inline-flex items-center gap-2 px-6 py-2 bg-neutral-900 text-white text-xs font-medium uppercase tracking-wider hover:bg-neutral-800 transition-colors"
                >
                  <User className="h-4 w-4" />
                  Login
                </Link>
              )}

            </div>
          </div>
        </div>
      </m.header>

      {/* Mega Menu */}
      <AnimatePresence>
        {shopMenuOpen && (
          <MegaMenu onClose={() => setShopMenuOpen(false)} initialCategories={categories} />
        )}
      </AnimatePresence>

      {/* Cart Drawer: mounted from its first opening on (then it can animate open and closed) */}
      {cartDrawerUsed && <CartDrawer open={cartDrawerOpen} onOpenChange={setCartDrawerOpen} />}

      {/* Search Dialog */}
      {/* Keyed by page: each page starts the dialog afresh (empty query, recent searches re-read),
          as it did when every page mounted its own header */}
      {searchUsed && <SearchDialog key={pathname} open={searchOpen} onOpenChange={setSearchOpen} />}
    </>
  );
}
