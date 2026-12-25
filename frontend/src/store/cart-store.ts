import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CartItem, Product } from '@/types';
import { finalPriceOf, reconcileCart, roundMoney, type CartChange, type CurrentProduct } from '@/lib/pricing';

/** What happened when items were added: how many went in, and whether stock stopped the rest. */
export interface AddResult {
  added: number;
  /** The cart quantity of this product after the call. */
  quantity: number;
  /** True when fewer than asked were added because of stock. */
  limited: boolean;
  /** The stock the cart was limited to. */
  stock: number;
}

interface CartStore {
  items: CartItem[];
  /** The coupon code the shopper applied in the cart; the server checks it again at checkout. */
  couponCode: string | null;
  addItem: (product: Product, quantity?: number) => AddResult;
  removeItem: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  setCouponCode: (code: string | null) => void;
  /** Brings the saved lines up to date with the shop's current prices and stock (see reconcileCart). */
  applyCurrent: (current: CurrentProduct[]) => CartChange[];
  getItemCount: () => number;
  getSubtotal: () => number;
}

const stockOf = (product: Product): number =>
  typeof product.stock === 'number' && Number.isFinite(product.stock) ? Math.max(0, product.stock) : 0;

/** The cart's subtotal. Use it on `items` read from a selector so the value follows every change. */
export function cartSubtotal(items: CartItem[]): number {
  return roundMoney(items.reduce((total, item) => total + item.price * item.quantity, 0));
}

/** How many pieces the cart holds. */
export function cartCount(items: CartItem[]): number {
  return items.reduce((total, item) => total + item.quantity, 0);
}

export const useCartStore = create<CartStore>()(
  persist(
    (set, get) => ({
      items: [],
      couponCode: null,

      addItem: (product, quantity = 1) => {
        const stock = stockOf(product);
        const existing = get().items.find((item) => item.product._id === product._id);
        const current = existing?.quantity ?? 0;
        const wanted = Math.max(0, Math.floor(quantity));
        const next = Math.min(stock, current + wanted);
        const added = Math.max(0, next - current);
        const result: AddResult = { added, quantity: next, limited: added < wanted, stock };
        if (added === 0) return result;

        set((state) => {
          if (existing) {
            return {
              items: state.items.map((item) =>
                item.product._id === product._id ? { ...item, product, quantity: next, price: finalPriceOf(product) } : item
              ),
            };
          }
          return {
            items: [...state.items, { product, quantity: next, price: finalPriceOf(product) }],
          };
        });
        return result;
      },

      removeItem: (productId) => {
        set((state) => ({
          items: state.items.filter((item) => item.product._id !== productId),
        }));
      },

      updateQuantity: (productId, quantity) => {
        if (quantity <= 0) {
          get().removeItem(productId);
          return;
        }

        set((state) => ({
          items: state.items.map((item) =>
            item.product._id === productId
              ? { ...item, quantity: Math.min(Math.floor(quantity), stockOf(item.product)) || 1 }
              : item
          ),
        }));
      },

      clearCart: () => {
        set({ items: [], couponCode: null });
      },

      setCouponCode: (code) => {
        set({ couponCode: code });
      },

      applyCurrent: (current) => {
        const { lines, changes } = reconcileCart(get().items, current);
        // Always stored, so the stock caps follow the shop even when nothing needs saying
        set({ items: lines as CartItem[] });
        return changes;
      },

      getItemCount: () => cartCount(get().items),

      getSubtotal: () => cartSubtotal(get().items),
    }),
    {
      name: 'cart-storage',
    }
  )
);
