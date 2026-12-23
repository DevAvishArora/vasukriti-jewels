import { toast } from 'sonner';
import type { AddResult } from '@/store/cart-store';

/** Tells the shopper what adding to the cart did, including when stock stopped it. */
export function announceAddToCart(productName: string, result: AddResult): void {
  if (result.stock <= 0) {
    toast.error('Sold out', { description: `${productName} is out of stock` });
    return;
  }
  if (result.added === 0) {
    toast.info(`Only ${result.stock} available`, {
      description: `Your cart already has all ${result.stock} of ${productName}`,
    });
    return;
  }
  if (result.limited) {
    toast.success('Added to cart', {
      description: `Only ${result.stock} available: your cart now has ${result.quantity} of ${productName}`,
    });
    return;
  }
  toast.success('Added to cart', { description: `${result.added} x ${productName}` });
}
