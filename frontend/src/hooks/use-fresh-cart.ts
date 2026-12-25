'use client';

import { useEffect } from 'react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { formatRupees, type CartChange } from '@/lib/pricing';
import { useCartStore } from '@/store/cart-store';

/** What the shopper is told about a change to their bag. */
export function cartChangeMessage(change: CartChange): string {
  switch (change.kind) {
    case 'price':
      return `${change.name} now costs ${formatRupees(change.to)} (was ${formatRupees(change.from)}).`;
    case 'stock':
      return `Only ${change.stock} of ${change.name} ${change.stock === 1 ? 'is' : 'are'} left: your bag now holds ${change.quantity}.`;
    case 'sold-out':
      return `${change.name} has sold out. Remove it to check out.`;
    case 'gone':
      return `${change.name} is no longer sold and was taken out of your bag.`;
  }
}

/**
 * Brings the bag up to date with the shop's current prices and stock (GET /products/bag/current)
 * while `enabled`, and again whenever its pieces change. The bag lives in the browser with each
 * product as it was when added; an admin may have changed a price or the stock since.
 */
export function useFreshCart(enabled = true): void {
  const ids = useCartStore((state) => state.items.map((item) => item.product._id).join(','));

  useEffect(() => {
    if (!enabled || !ids) return;
    let active = true;
    axiosInstance
      .get('/products/bag/current', { params: { ids } })
      .then((response) => {
        const current: unknown = response.data?.data?.products;
        // Only a well-formed answer may change the bag: a missing list must not empty it
        if (!active || !Array.isArray(current)) return;
        for (const change of useCartStore.getState().applyCurrent(current)) {
          toast.info(cartChangeMessage(change), { duration: 8000 });
        }
      })
      .catch(() => {
        // Offline, or the API is waking up: the bag shows what was saved. Nothing is lost, and
        // the checkout prices the order on the server (POST /orders/quote) whatever the bag says.
      });
    return () => {
      active = false;
    };
  }, [enabled, ids]);
}
