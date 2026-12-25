'use client';

import { useRef } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { m, AnimatePresence, LazyMotion } from 'framer-motion';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetFooter,
} from '@/components/ui/sheet';
import { loaderFor } from '@/lib/image-loader';
import { cartSubtotal, useCartStore } from '@/store/cart-store';
import { categoryName } from '@/lib/product';
import { useStoreSettings } from '@/hooks/use-store-settings';
import { useFreshCart } from '@/hooks/use-fresh-cart';
import { freeShippingLine } from '@/lib/pricing';
import { BACKDROP_MOTION, PANEL_MOTION } from '@/components/client/layout/overlay-motion';
import { useContinueEntry } from '@/components/client/layout/lazy-overlay';
import { returnFocusTarget } from '@/components/client/layout/overlay-shells';

const loadDomMax = () => import('@/lib/motion-max').then((mod) => mod.default);

interface CartDrawerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** A shell of the drawer stood in for this opening: carry on its slide (see lazy-overlay). */
  readonly fromShell?: boolean;
}

export function CartDrawer({ open, onOpenChange, fromShell = false }: CartDrawerProps) {
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const panelRef = useContinueEntry(fromShell);
  const items = useCartStore((state) => state.items);
  const updateQuantity = useCartStore((state) => state.updateQuantity);
  const removeItem = useCartStore((state) => state.removeItem);

  // Derived from the items on every render, so it follows every add, remove and quantity change
  const subtotal = cartSubtotal(items);
  const { rules } = useStoreSettings();
  // Current prices and stock while the drawer is open (after it shows: nothing waits for this)
  useFreshCart(open);
  const shippingLine = freeShippingLine(rules);

  const handleQuantityChange = (productId: string, newQuantity: number) => {
    if (newQuantity >= 1) {
      updateQuantity(productId, newQuantity);
    }
  };

  const handleRemoveItem = (productId: string) => {
    removeItem(productId);
  };

  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const stepper = 'h-11 w-11 flex items-center justify-center border border-rule text-jade-800 hover:border-jade-800 disabled:opacity-30 disabled:cursor-not-allowed transition-colors';

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        ref={panelRef}
        className={`sf flex w-full flex-col gap-0 border-l-0 bg-ivory p-0 sm:max-w-md ${PANEL_MOTION}`}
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
        <SheetHeader className="border-b border-rule px-6 pb-5 pt-7 [@media(max-height:500px)]:pb-2 [@media(max-height:500px)]:pt-3">
          <SheetTitle className="font-display text-[1.75rem] font-normal text-jade-800 [@media(max-height:500px)]:text-xl">
            Your bag
            <span className="ml-2 font-body text-sm text-ink-muted">
              ({count} {count === 1 ? 'piece' : 'pieces'})
            </span>
          </SheetTitle>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          {items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div aria-hidden="true" className="sf-arch-frame mb-7 h-32 w-24">
                <div className="sf-arch flex h-full items-center justify-center bg-ivory-deep">
                  <ShoppingBag className="h-7 w-7 text-gilt-700" strokeWidth={1.2} />
                </div>
              </div>
              <h3 className="font-display text-2xl text-jade-800">Your bag is empty</h3>
              <p className="mt-2 text-sm text-ink-muted">The collection is waiting for you.</p>
              <Link href="/shop" className="sf-btn sf-btn-jade mt-7" onClick={() => onOpenChange(false)}>
                Continue Shopping
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-rule">
              {/* The items re-flow with a layout animation when one is removed: that needs domMax,
                  loaded after the page and only here (the site's other animations use domAnimation).
                  They are drawn at once when the drawer opens (initial={false}): the panel's own
                  slide is the only opening motion, and nothing waits for domMax to arrive. */}
              <LazyMotion features={loadDomMax}>
                <AnimatePresence mode="popLayout" initial={false}>
                  {items.map((item) => (
                    <m.li
                      key={item.product._id}
                      layout
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: -60 }}
                      transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                      className="flex gap-4 py-5"
                    >
                      <Link
                        href={`/products/${item.product.slug}`}
                        className="relative h-[100px] w-20 flex-shrink-0 overflow-hidden rounded-t-full border border-gilt-500/60 bg-ivory-deep"
                        onClick={() => onOpenChange(false)}
                        tabIndex={-1}
                        aria-hidden="true"
                      >
                        <Image
                          src={item.product.images?.[0]?.url || '/placeholder-product.jpg'}
                          loader={loaderFor(item.product.images?.[0]?.url)}
                          alt=""
                          fill
                          sizes="80px"
                          className="object-cover"
                        />
                      </Link>

                      <div className="flex min-w-0 flex-1 flex-col">
                        <div className="flex justify-between gap-2">
                          <div className="min-w-0">
                            <Link
                              href={`/products/${item.product.slug}`}
                              className="line-clamp-2 font-display text-[1.05rem] leading-snug text-jade-800 hover:text-gilt-700"
                              onClick={() => onOpenChange(false)}
                            >
                              {item.product.name}
                            </Link>
                            {categoryName(item.product) && <p className="mt-0.5 text-xs text-ink-muted">{categoryName(item.product)}</p>}
                          </div>
                          <button
                            onClick={() => handleRemoveItem(item.product._id)}
                            className="-mr-3 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center text-ink-muted transition-colors hover:text-ruby"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
                          </button>
                        </div>

                        <div className="mt-auto flex items-center justify-between pt-3">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Decrease quantity of ${item.product.name}`}
                              onClick={() => handleQuantityChange(item.product._id, item.quantity - 1)}
                              disabled={item.quantity <= 1}
                              className={stepper}
                            >
                              <Minus className="h-3 w-3" strokeWidth={1.6} aria-hidden="true" />
                            </button>
                            <span className="min-w-[2rem] text-center text-sm tabular-nums">{item.quantity}</span>
                            <button
                              type="button"
                              aria-label={`Increase quantity of ${item.product.name}`}
                              onClick={() => handleQuantityChange(item.product._id, item.quantity + 1)}
                              disabled={item.quantity >= (item.product.stock || 0)}
                              className={stepper}
                            >
                              <Plus className="h-3 w-3" strokeWidth={1.6} aria-hidden="true" />
                            </button>
                          </div>
                          <div className="text-right">
                            <p className="sf-price text-sm">₹{(item.price * item.quantity).toLocaleString('en-IN')}</p>
                            {item.product.discount > 0 && (
                              <p className="text-xs text-ink-muted line-through">₹{(item.product.price * item.quantity).toLocaleString('en-IN')}</p>
                            )}
                          </div>
                        </div>
                      </div>
                    </m.li>
                  ))}
                </AnimatePresence>
              </LazyMotion>
            </ul>
          )}
        </div>

        {/* A phone held sideways (under 500px tall) gets a compact header and footer, so the items
            keep most of the height */}
        {items.length > 0 && (
          <SheetFooter className="border-t border-rule bg-paper px-6 pb-6 pt-5 [@media(max-height:500px)]:pb-3 [@media(max-height:500px)]:pt-3">
            <div className="w-full space-y-4 [@media(max-height:500px)]:space-y-2">
              <div className="flex items-baseline justify-between">
                <span className="sf-label mb-0">Subtotal</span>
                <span className="sf-price text-xl">₹{subtotal.toLocaleString('en-IN')}</span>
              </div>
              <p className="text-center text-xs text-ink-muted">
                {/* Prices include GST (owner decision): nothing is added on top but shipping */}
                Prices include GST.{shippingLine ? ` ${shippingLine}.` : ' Shipping is calculated at checkout.'}
              </p>
              <div className="grid gap-2.5">
                <Link href="/cart" className="sf-btn sf-btn-jade w-full" onClick={() => onOpenChange(false)}>
                  View bag
                </Link>
                <Link href="/shop" className="sf-btn sf-btn-line w-full [@media(max-height:500px)]:hidden" onClick={() => onOpenChange(false)}>
                  Continue Shopping
                </Link>
              </div>
            </div>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}
