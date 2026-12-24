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

export interface Colourway<P> {
  product: P;
  /** The colourway's own words, e.g. "Pastel Garden" for "Enamel Segmented Bangle Pastel Garden". */
  label: string;
}

const words = (name: string) => name.trim().split(/\s+/);

/** How many leading words two names share. */
function sharedPrefix(a: string[], b: string[]): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n].toLowerCase() === b[n].toLowerCase()) n += 1;
  return n;
}

/**
 * The colourways of a piece: the products sold as the same design in other colours. The shop
 * names them "<design>, <colourway>" (Enamel Bangle, Black Pearl) or "<design> <colourway>"
 * (Enamel Segmented Bangle Pastel Garden). Candidates are matched on the design part: the text
 * before the comma, or at least two leading words that make up at least half of the name.
 * Returns [] when the piece has no siblings; otherwise every colourway, the piece itself first.
 */
export function colourwaysOf<P extends { _id: string; name: string }>(product: P, candidates: readonly P[]): Colourway<P>[] {
  const comma = product.name.indexOf(',');
  if (comma > 0) {
    const design = product.name.slice(0, comma).trim().toLowerCase();
    const label = (p: P) => p.name.slice(p.name.indexOf(',') + 1).trim();
    const siblings = candidates.filter(
      (p) => p._id !== product._id && p.name.includes(',') && p.name.slice(0, p.name.indexOf(',')).trim().toLowerCase() === design
    );
    return siblings.length === 0 ? [] : [product, ...siblings].map((p) => ({ product: p, label: label(p) }));
  }

  const own = words(product.name);
  let design = 0;
  const siblings: P[] = [];
  for (const candidate of candidates) {
    if (candidate._id === product._id || candidate.name.includes(',')) continue;
    const theirs = words(candidate.name);
    const shared = sharedPrefix(own, theirs);
    // The design must be at least two words, half of each name, and leave a colour on both
    if (shared >= 2 && shared * 2 >= own.length && shared * 2 >= theirs.length && shared < own.length && shared < theirs.length) {
      siblings.push(candidate);
      design = design === 0 ? shared : Math.min(design, shared);
    }
  }
  if (siblings.length === 0) return [];
  return [product, ...siblings].map((p) => ({ product: p, label: words(p.name).slice(design).join(' ') }));
}
