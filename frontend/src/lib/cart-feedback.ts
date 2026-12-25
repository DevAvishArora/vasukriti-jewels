import { toast } from 'sonner';
import type { AddResult } from '@/store/cart-store';
import { useBagUi } from '@/store/bag-ui-store';
import type { Product } from '@/types';

/**
 * Tells the shopper what adding to the bag did. A piece that went in opens the "Added to your
 * bag" panel (components/client/cart/added-to-bag.tsx): it stays until closed, shows the piece
 * and the bag, and leads to the bag and checkout (NN/g: clear, persistent cart feedback). When
 * stock stopped the add entirely, a toast says why.
 */
export function announceAddToCart(product: Product, result: AddResult): void {
  if (result.stock <= 0) {
    toast.error('Sold out', { description: `${product.name} is out of stock` });
    return;
  }
  if (result.added === 0) {
    toast.info(`Only ${result.stock} available`, {
      description: `Your bag already has all ${result.stock} of ${product.name}`,
    });
    return;
  }
  useBagUi.getState().showAdded({
    product,
    added: result.added,
    quantity: result.quantity,
    limitedTo: result.limited ? result.stock : null,
  });
}
