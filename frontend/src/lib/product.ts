import type { Product } from '@/types';

type WithCategory = { category?: Product['category'] | { _id?: string; name?: string } | null };

/** The product's category name, or undefined when the category is missing or not populated. */
export function categoryName(product: WithCategory | null | undefined): string | undefined {
  const category = product?.category;
  if (category && typeof category === 'object' && typeof category.name === 'string' && category.name) {
    return category.name;
  }
  return undefined;
}

/** The product's category id, whether populated or not, or undefined when it has none. */
export function categoryId(product: WithCategory | null | undefined): string | undefined {
  const category = product?.category;
  if (!category) return undefined;
  if (typeof category === 'string') return category;
  return category._id || undefined;
}

/** How many more of this product can be put in a cart that already holds `inCart`. */
export function remainingStock(product: Pick<Product, 'stock'>, inCart = 0): number {
  const stock = Number.isFinite(product.stock) ? product.stock : 0;
  return Math.max(0, stock - inCart);
}
