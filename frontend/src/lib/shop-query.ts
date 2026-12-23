/**
 * The shop's URL state and the `/products` query it sends. The server page and the client shop
 * build the query with the same function, so the page the server rendered is the page the
 * client would have asked for.
 */

export const PRICE_CEILING = 5000;
export const SHOP_PAGE_SIZE = 12;
const SORTS = new Set(['-createdAt', 'createdAt', 'price', '-price', 'name', '-name', '-rating.average']);

export interface ShopUrlState {
  categorySlug: string | null;
  minPrice: number;
  maxPrice: number;
  sort: string;
}

export interface ShopFilters {
  categories: string[];
  minPrice: number;
  maxPrice: number;
}

/** The shop's starting state from the URL: ?category=<slug>, ?minPrice, ?maxPrice, ?sort or ?sortBy&order. */
export function stateFromUrl(params: URLSearchParams): ShopUrlState {
  const number = (name: string) => {
    const value = Number(params.get(name));
    return Number.isFinite(value) && value > 0 ? value : undefined;
  };
  let sort = params.get('sort') || '-createdAt';
  const sortBy = params.get('sortBy');
  if (sortBy) sort = `${params.get('order') === 'asc' ? '' : '-'}${sortBy}`;
  return {
    categorySlug: params.get('category') || null,
    minPrice: number('minPrice') ?? 0,
    maxPrice: number('maxPrice') ?? PRICE_CEILING,
    sort: SORTS.has(sort) ? sort : '-createdAt',
  };
}

/**
 * The `/products` query string for a page of the shop. Ticked categories are sent by id; a
 * category from the URL that is not resolved to an id yet is sent by slug (the API takes both).
 * Returns null when nothing can match (a maximum price of 0), so no request is sent.
 */
export function productQuery(filters: ShopFilters, categorySlug: string | null, sort: string, page: number): string | null {
  // A maximum of 0 matches nothing (the API reads maxPrice=0 as "no maximum")
  if (filters.maxPrice <= 0) return null;
  const params = new URLSearchParams({ page: page.toString(), limit: String(SHOP_PAGE_SIZE), sort });
  if (filters.categories.length > 0) {
    params.append('category', filters.categories.join(','));
  } else if (categorySlug) {
    params.append('category', categorySlug);
  }
  if (filters.minPrice > 0) params.append('minPrice', filters.minPrice.toString());
  if (filters.maxPrice < PRICE_CEILING) params.append('maxPrice', filters.maxPrice.toString());
  return params.toString();
}
