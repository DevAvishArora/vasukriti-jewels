'use client';

import { useEffect } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CheckCircle2, X } from 'lucide-react';
import { useBagUi } from '@/store/bag-ui-store';
import { cartCount, cartSubtotal, useCartStore } from '@/store/cart-store';
import { loaderFor } from '@/lib/image-loader';
import { formatRupees, finalPriceOf } from '@/lib/pricing';
import { useStoreSettings } from '@/hooks/use-store-settings';

const ICON = { strokeWidth: 1.4, 'aria-hidden': true } as const;

/**
 * "Added to your bag": the answer to every Add to bag (product page, product cards). It shows
 * the piece, what the bag now holds, how far free shipping is, and leads straight to the bag
 * (the drawer, which opens at once) or to checkout. It does not take focus or block the page,
 * and stays until the shopper closes it, opens the bag or moves to another page: feedback that
 * fades by itself is missed (NN/g, "Adding an Item to a Shopping Cart: Provide Clear, Persistent
 * Feedback"). On a phone it sits above the bottom bar, within the thumb's reach; on a desktop at the right, under the header's icons, so the bag button stays free.
 */
export function AddedToBag() {
  const added = useBagUi((state) => state.added);
  const clearAdded = useBagUi((state) => state.clearAdded);
  const setDrawerOpen = useBagUi((state) => state.setDrawerOpen);
  const items = useCartStore((state) => state.items);
  const { rules } = useStoreSettings();
  const pathname = usePathname();

  // Moving to another page closes it
  useEffect(() => {
    useBagUi.getState().clearAdded();
  }, [pathname]);

  // Escape closes it (when no dialog of its own has the key)
  useEffect(() => {
    if (!added) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('[role="dialog"][aria-modal="true"]')) clearAdded();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [added, clearAdded]);

  const count = cartCount(items);
  const subtotal = cartSubtotal(items);
  const toFreeShipping =
    rules.shippingEnabled && Number.isFinite(rules.freeShippingThreshold) && subtotal < rules.freeShippingThreshold
      ? rules.freeShippingThreshold - subtotal
      : 0;
  const photo = added?.product.images?.[0]?.url;

  return (
    // Always in the page, so a screen reader hears each new confirmation
    <div aria-live="polite" className="pointer-events-none fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[45] lg:inset-x-auto lg:bottom-auto lg:right-6 lg:top-28 lg:w-[380px]">
      {added && (
        <section
          key={added.id}
          aria-labelledby="added-to-bag-title"
          data-testid="added-to-bag"
          className="sf-added-in sf-panel pointer-events-auto border-gilt-500 p-4 shadow-[0_18px_40px_-20px_rgb(6_28_21/0.5)]"
        >
          <div className="flex items-start gap-3">
            <span className="relative h-[70px] w-14 shrink-0 overflow-hidden rounded-t-full border border-gilt-500/60 bg-ivory-deep">
              {photo && <Image src={photo} loader={loaderFor(photo)} alt="" fill sizes="56px" className="object-cover" />}
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="added-to-bag-title" className="flex items-center gap-1.5 font-display text-lg leading-tight text-jade-800">
                <CheckCircle2 className="h-[18px] w-[18px] shrink-0 text-jade-800" {...ICON} />
                Added to your bag
              </h2>
              <p className="mt-1 truncate text-sm text-ink">{added.product.name}</p>
              <p className="text-sm text-ink-muted">
                {added.added} × {formatRupees(finalPriceOf(added.product))}
                {added.limitedTo !== null && <span className="text-gilt-700"> · only {added.limitedTo} available</span>}
              </p>
            </div>
            <button
              type="button"
              onClick={clearAdded}
              aria-label="Close"
              className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-jade-800 hover:bg-ivory"
            >
              <X className="h-5 w-5" {...ICON} />
            </button>
          </div>

          <div className="mt-3 flex items-baseline justify-between border-t border-rule pt-3 text-sm">
            <span className="text-ink-muted">
              Your bag: {count} {count === 1 ? 'piece' : 'pieces'}
            </span>
            <span className="sf-price text-base">{formatRupees(subtotal)}</span>
          </div>
          {toFreeShipping > 0 && <p className="mt-1 text-xs text-gilt-700">Add {formatRupees(toFreeShipping)} more for free shipping</p>}

          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                clearAdded();
                setDrawerOpen(true);
              }}
              className="sf-btn sf-btn-line sf-btn-sm"
            >
              View bag
            </button>
            <Link href="/checkout" onClick={clearAdded} className="sf-btn sf-btn-jade sf-btn-sm">
              Checkout
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
