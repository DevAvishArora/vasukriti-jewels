'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { m, AnimatePresence } from 'framer-motion';
import { useAuthStore } from '@/store/auth-store';
import { useCartStore } from '@/store/cart-store';
import { useBagUi } from '@/store/bag-ui-store';
import { useWishlistStore } from '@/store/wishlist-store';
import { Search, ShoppingBag, Heart, User, LogOut, Package, Settings, ChevronDown, Menu } from 'lucide-react';
import dynamic from 'next/dynamic';
import type { Category } from '@/types';
import { Wordmark } from '@/components/emerald/wordmark';
import { lazyOverlay, preloadOn, whenPageIdle } from './lazy-overlay';
import { BagShell, SearchShell } from './overlay-shells';
import { mobileMenuCode } from './mobile-nav';

// None of the Shop menu, bag drawer and search dialog is visible when a page loads, so their code
// is not part of its first download. The bag and search are fetched once the page is idle (and
// when the pointer or focus reaches their buttons). Their first opening, and a tap that comes
// before the code, get a shell of the overlay in the frame after the tap while the real one
// renders behind it (lazy-overlay.tsx, overlay-shells.tsx).
const MegaMenu = dynamic(() => import('./mega-menu').then((mod) => mod.MegaMenu));
const cartDrawerCode = lazyOverlay(() => import('@/components/client/cart/cart-drawer'));
const searchDialogCode = lazyOverlay(() => import('@/components/client/search/search-dialog'));

interface LuxuryNavbarProps {
  onMobileMenuToggle?: () => void;
  /** The categories the page came with, for the Shop menu and nav row; undefined when they load on opening. */
  categories?: Category[];
}

/** True from the first render where `value` is true on. */
function useLatch(value: boolean): boolean {
  const [latched, setLatched] = useState(value);
  if (value && !latched) setLatched(true);
  return latched || value;
}

const ICON = { strokeWidth: 1.4, 'aria-hidden': true } as const;

// On a touch screen (a tablet held sideways shows this row) each link's target grows upwards to
// 44 px, keeping the gold underline where it is
const navLink =
  'sf-caps text-[0.8125rem] leading-[17px] text-jade-800 py-1 pointer-coarse:pt-[23px] pointer-coarse:-mt-[19px] bg-[linear-gradient(var(--color-gilt-500),var(--color-gilt-500))] bg-no-repeat bg-[length:0%_1px] bg-[position:50%_100%] hover:bg-[length:100%_1px] transition-[background-size] duration-300';

/**
 * The storefront header (Emerald Darbar): on a desktop a search field, the centred wordmark and
 * the account, wishlist and bag icons, with the navigation on a row of its own between gold
 * hairlines; on a phone a compact bar (menu, wordmark, search, bag) that stays at the top.
 */
export function LuxuryNavbar({ onMobileMenuToggle, categories }: LuxuryNavbarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, isAuthenticated, logout } = useAuthStore();
  const { items: cartItems } = useCartStore();
  const { items: wishlistItems } = useWishlistStore();

  const [shopMenuOpen, setShopMenuOpen] = useState(false);
  const [pagesOpen, setPagesOpen] = useState(false);
  // In a store, so the "Added to your bag" panel can open the drawer too
  const cartDrawerOpen = useBagUi((state) => state.drawerOpen);
  const setCartDrawerOpen = useBagUi((state) => state.setDrawerOpen);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  // Whether the bag drawer and search dialog have been opened yet (see the lazy code above)
  const cartDrawerUsed = useLatch(cartDrawerOpen);
  const searchUsed = useLatch(searchOpen);
  // The real overlay, or its shell while the real one's code arrives or first renders
  // Whether the last opening came from the keyboard (a click with no pointer: event.detail 0)
  const [openedByKey, setOpenedByKey] = useState(false);
  const bag = cartDrawerCode.useStage(cartDrawerOpen, openedByKey);
  const search = searchDialogCode.useStage(searchOpen, openedByKey);
  // From the keyboard the overlay opens once its code is here (fetching began when the button
  // took focus), never through a shell: focus then goes straight into the real overlay
  const openFrom = (event: React.MouseEvent, code: { preload: () => Promise<unknown>; isLoaded: () => boolean }, open: () => void) => {
    const byKey = event.detail === 0;
    setOpenedByKey(byKey);
    if (byKey && !code.isLoaded()) code.preload().catch(() => {}).finally(open);
    else open();
  };
  const openBag = (event: React.MouseEvent) => openFrom(event, cartDrawerCode, () => setCartDrawerOpen(true));
  const openSearch = (event: React.MouseEvent) => openFrom(event, searchDialogCode, () => setSearchOpen(true));
  const shopButtonRef = useRef<HTMLButtonElement>(null);

  // The header stays mounted across pages (it lives in the store layout), so whatever it had
  // open closes when the page changes
  const [shownPath, setShownPath] = useState(pathname);
  if (pathname !== shownPath) {
    setShownPath(pathname);
    setShopMenuOpen(false);
    setPagesOpen(false);
    setShowProfileMenu(false);
    setSearchOpen(false);
  }

  // The bag drawer lives in a store shared with other components: it closes in an effect
  useEffect(() => {
    useBagUi.getState().setDrawerOpen(false);
  }, [pathname]);

  // Fetch the bag and search code once the page has loaded and is idle
  useEffect(
    () =>
      whenPageIdle(() => {
        cartDrawerCode.preload().catch(() => {});
        searchDialogCode.preload().catch(() => {});
      }),
    []
  );

  // Escape closes the desktop menus and gives focus back to the Shop button
  useEffect(() => {
    if (!shopMenuOpen && !pagesOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (shopMenuOpen) shopButtonRef.current?.focus();
      setShopMenuOpen(false);
      setPagesOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shopMenuOpen, pagesOpen]);

  const cartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const wishlistCount = wishlistItems.length;
  const navCategories = (categories ?? []).filter((c) => c.isActive !== false).slice(0, 3);

  const handleLogout = () => {
    logout();
    setShowProfileMenu(false);
    router.push('/');
  };

  // The visible count is part of the name (WCAG label-in-name)
  const bagLabel = cartCount > 0 ? `Bag, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}` : 'Bag';

  return (
    <>
      <header className="sticky top-0 z-50 bg-ivory/95 backdrop-blur-[6px] border-b border-rule lg:static lg:bg-ivory lg:backdrop-blur-none lg:border-b-0">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-16">
          {/* Phone bar */}
          <div className="grid grid-cols-[1fr_auto_1fr] items-center h-[60px] lg:hidden">
            <button
              {...preloadOn(mobileMenuCode.preload)}
              onClick={onMobileMenuToggle}
              className="-ml-2 h-11 w-11 inline-flex items-center justify-center text-jade-800"
              aria-label="Open menu"
            >
              <Menu className="h-6 w-6" {...ICON} />
            </button>
            <Wordmark size="sm" />
            <div className="flex justify-end items-center -mr-2">
              <button
                {...preloadOn(searchDialogCode.preload)}
                onClick={openSearch}
                className="h-11 w-11 inline-flex items-center justify-center text-jade-800"
                aria-label="Search"
              >
                <Search className="h-[22px] w-[22px]" {...ICON} />
              </button>
              <BagButton label={bagLabel} count={cartCount} onClick={openBag} />
            </div>
          </div>

          {/* Desktop: search, wordmark, account */}
          <div className="hidden lg:grid grid-cols-[1fr_auto_1fr] items-center pt-6">
            <div>
              <button
                {...preloadOn(searchDialogCode.preload)}
                onClick={openSearch}
                className="flex min-h-11 w-[300px] items-center gap-2.5 border border-rule bg-paper px-3.5 py-2.5 text-left text-sm text-ink-muted hover:border-[#cdbb97] transition-colors"
              >
                <Search className="h-5 w-5 text-ink-muted" {...ICON} />
                <span>Search bangles, earrings, gifts…</span>
              </button>
            </div>

            <Wordmark size="lg" />

            <div className="flex items-center justify-end gap-2">
              {isAuthenticated ? (
                <div className="relative">
                  <button
                    onClick={() => setShowProfileMenu(!showProfileMenu)}
                    className="flex h-11 items-center gap-2 px-2 text-jade-800"
                    aria-expanded={showProfileMenu}
                    // The visible first name is part of the name (WCAG label-in-name)
                    aria-label={`${user?.fullName.split(' ')[0] ?? ''} profile menu`.trim()}
                  >
                    <User className="h-[21px] w-[21px]" {...ICON} />
                    <span className="text-sm">{user?.fullName.split(' ')[0]}</span>
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showProfileMenu ? 'rotate-180' : ''}`} {...ICON} />
                  </button>

                  <AnimatePresence>
                    {showProfileMenu && (
                      <>
                        <button
                          type="button"
                          className="fixed inset-0 z-30 cursor-default"
                          onClick={() => setShowProfileMenu(false)}
                          onKeyDown={(e) => e.key === 'Escape' && setShowProfileMenu(false)}
                          aria-label="Close menu"
                        />
                        <m.div
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                          className="absolute right-0 top-full mt-2 z-40 w-60 sf-panel shadow-[0_18px_40px_-24px_rgb(6_28_21/0.45)] py-2"
                        >
                          <div className="px-4 py-3 border-b border-rule">
                            <p className="font-display text-base text-jade-800">{user?.fullName}</p>
                            <p className="text-xs text-ink-muted break-all">{user?.email}</p>
                          </div>
                          <MenuLink href="/account/orders" onClick={() => setShowProfileMenu(false)} icon={<Package className="h-4 w-4" {...ICON} />}>
                            My Orders
                          </MenuLink>
                          <MenuLink href="/account/profile" onClick={() => setShowProfileMenu(false)} icon={<Settings className="h-4 w-4" {...ICON} />}>
                            Settings
                          </MenuLink>
                          {user?.role === 'admin' && (
                            <MenuLink href="/admin" onClick={() => setShowProfileMenu(false)} icon={<Settings className="h-4 w-4" {...ICON} />}>
                              Admin Panel
                            </MenuLink>
                          )}
                          <div className="border-t border-rule mt-2 pt-2">
                            <button
                              onClick={handleLogout}
                              className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-ruby hover:bg-ivory transition-colors"
                            >
                              <LogOut className="h-4 w-4" {...ICON} />
                              Logout
                            </button>
                          </div>
                        </m.div>
                      </>
                    )}
                  </AnimatePresence>
                </div>
              ) : (
                <Link href="/login" className="h-11 w-11 inline-flex items-center justify-center text-jade-800" aria-label="Sign in">
                  <User className="h-[21px] w-[21px]" {...ICON} />
                </Link>
              )}

              <Link
                href="/account/wishlist"
                className="relative h-11 w-11 inline-flex items-center justify-center text-jade-800"
                aria-label={wishlistCount > 0 ? `Wishlist, ${wishlistCount} saved` : 'Wishlist'}
              >
                <Heart className="h-[21px] w-[21px]" {...ICON} />
                {wishlistCount > 0 && <Count value={wishlistCount} />}
              </Link>

              <BagButton label={bagLabel} count={cartCount} onClick={openBag} />
            </div>
          </div>

          {/* Desktop navigation row */}
          <nav
            aria-label="Main"
            className="relative hidden lg:flex items-center justify-center gap-11 mt-6 py-4 border-y border-rule"
            onMouseLeave={() => setShopMenuOpen(false)}
          >
            <button
              ref={shopButtonRef}
              className={`${navLink} inline-flex items-center gap-1.5`}
              onMouseEnter={() => {
                setShopMenuOpen(true);
                setPagesOpen(false);
              }}
              onClick={() => setShopMenuOpen((open) => !open)}
              aria-expanded={shopMenuOpen}
            >
              Shop
              <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-300 ${shopMenuOpen ? 'rotate-180' : ''}`} {...ICON} />
            </button>
            <Link href="/shop?sort=-createdAt" className={navLink} onMouseEnter={() => setShopMenuOpen(false)}>
              New arrivals
            </Link>
            {navCategories.map((category) => (
              <Link
                key={category._id}
                href={`/shop?category=${category.slug}`}
                className={navLink}
                onMouseEnter={() => setShopMenuOpen(false)}
              >
                {category.name}
              </Link>
            ))}
            <Link href="/shop?minPrice=0&maxPrice=1000" className={navLink} onMouseEnter={() => setShopMenuOpen(false)}>
              Gifts under ₹1,000
            </Link>
            <div
              className="relative"
              onMouseEnter={() => {
                setPagesOpen(true);
                setShopMenuOpen(false);
              }}
              onMouseLeave={() => setPagesOpen(false)}
            >
              <button
                className={`${navLink} inline-flex items-center gap-1.5`}
                onClick={() => setPagesOpen((open) => !open)}
                aria-expanded={pagesOpen}
              >
                About
                <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-300 ${pagesOpen ? 'rotate-180' : ''}`} {...ICON} />
              </button>
              <div
                className={`absolute left-1/2 -translate-x-1/2 top-full pt-4 z-40 transition-[opacity,transform,visibility] duration-200 ${
                  pagesOpen ? 'opacity-100 visible translate-y-0' : 'opacity-0 invisible -translate-y-1'
                }`}
              >
                <div className="sf-panel shadow-[0_18px_40px_-24px_rgb(6_28_21/0.45)] py-2 w-48">
                  <MenuLink href="/about" onClick={() => setPagesOpen(false)}>About Us</MenuLink>
                  <MenuLink href="/faq" onClick={() => setPagesOpen(false)}>FAQ</MenuLink>
                  <MenuLink href="/contact" onClick={() => setPagesOpen(false)}>Contact</MenuLink>
                </div>
              </div>
            </div>

            <AnimatePresence>
              {shopMenuOpen && <MegaMenu onClose={() => setShopMenuOpen(false)} initialCategories={categories} />}
            </AnimatePresence>
          </nav>
        </div>
      </header>

      {/* Bag drawer: mounted from its first opening on (then it can animate open and closed) */}
      {cartDrawerUsed && bag.mod && <bag.mod.CartDrawer open={cartDrawerOpen} onOpenChange={setCartDrawerOpen} fromShell={bag.fromShell} />}
      {bag.shell && <BagShell count={cartCount} onClose={() => setCartDrawerOpen(false)} failed={bag.failed} />}

      {/* Keyed by page: each page starts the dialog afresh (empty query, recent searches re-read) */}
      {searchUsed && search.mod && (
        <search.mod.SearchDialog key={pathname} open={searchOpen} onOpenChange={setSearchOpen} fromShell={search.fromShell} />
      )}
      {search.shell && <SearchShell onClose={() => setSearchOpen(false)} failed={search.failed} />}
    </>
  );
}

function Count({ value }: { readonly value: number }) {
  return (
    <span
      aria-hidden="true"
      className="absolute right-0.5 top-0.5 min-w-[18px] h-[18px] px-1 inline-flex items-center justify-center rounded-full bg-jade-800 text-[10px] font-bold text-ivory ring-2 ring-ivory"
    >
      {value}
    </span>
  );
}

function BagButton({ label, count, onClick }: { readonly label: string; readonly count: number; readonly onClick: (event: React.MouseEvent) => void }) {
  return (
    <button
      {...preloadOn(cartDrawerCode.preload)}
      onClick={onClick}
      className="relative h-11 w-11 inline-flex items-center justify-center text-jade-800"
      aria-label={label}
    >
      <ShoppingBag className="h-[22px] w-[22px]" {...ICON} />
      {count > 0 && <Count value={count} />}
    </button>
  );
}

function MenuLink({
  href,
  onClick,
  icon,
  children,
}: {
  readonly href: string;
  readonly onClick: () => void;
  readonly icon?: React.ReactNode;
  readonly children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className="flex items-center gap-3 px-4 py-2.5 text-sm text-ink hover:bg-ivory hover:text-jade-800 transition-colors"
    >
      {icon}
      {children}
    </Link>
  );
}
