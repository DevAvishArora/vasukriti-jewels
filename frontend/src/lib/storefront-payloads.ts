/**
 * How the storefront reads the API's public responses. The server pages (lib/storefront-data.ts)
 * and the client components' own fallback fetches use the same functions, so a section shows the
 * same thing whichever side loaded it. Every function accepts any body, a missing or malformed one
 * included, and returns the section's "nothing to show" value for it.
 */

/** The `{ success, data }` envelope every public endpoint answers with. */
export interface ApiEnvelope {
  success?: boolean;
  data?: unknown;
  message?: string;
}

const dataOf = (body: unknown): unknown =>
  body && typeof body === 'object' ? (body as ApiEnvelope).data : undefined;

/** Active hero slides in their admin order; none when the body has none. */
export function heroesFrom<T extends { order: number }>(body: unknown): T[] {
  const data = dataOf(body);
  return Array.isArray(data) ? [...(data as T[])].sort((a, b) => a.order - b.order) : [];
}

/** The active promotional bar, or null when there is none (the bar is then not shown). */
export function promoBarFrom<T>(body: unknown): T | null {
  const envelope = body as ApiEnvelope | null | undefined;
  return envelope?.success && envelope.data ? (envelope.data as T) : null;
}

/** Categories from `/categories`, whether the API nests them under `categories` or not. */
export function categoriesFrom<T>(body: unknown): T[] {
  const data = dataOf(body);
  if (Array.isArray(data)) return data as T[];
  const nested = data && typeof data === 'object' ? (data as { categories?: unknown }).categories : undefined;
  return Array.isArray(nested) ? (nested as T[]) : [];
}

export interface ProductPage<T> {
  products: T[];
  totalPages: number;
  totalProducts: number;
}

/** One page of `/products`: the products and the totals the shop shows. */
export function productPageFrom<T>(body: unknown): ProductPage<T> {
  const data = dataOf(body) as
    | T[]
    | { products?: T[]; pagination?: { totalPages?: number; totalProducts?: number; total?: number } }
    | undefined;
  const products = Array.isArray(data) ? data : (data?.products ?? []);
  const pagination = Array.isArray(data) ? undefined : data?.pagination;
  return {
    products,
    totalPages: pagination?.totalPages || 1,
    totalProducts: pagination?.totalProducts ?? pagination?.total ?? products.length,
  };
}

/** One product from `/products/:slug`, or null when the body holds none. */
export function productFrom<T>(body: unknown): T | null {
  const data = dataOf(body) as { product?: T } | T | undefined;
  if (!data || typeof data !== 'object') return null;
  return ((data as { product?: T }).product ?? data) as T;
}

/** The Why Choose Us features, or null when the CMS has none (the built-in one is shown). */
export function whyChooseUsFrom<T>(body: unknown): T[] | null {
  const envelope = body as ApiEnvelope | null | undefined;
  return envelope?.success && Array.isArray(envelope.data) && envelope.data.length > 0 ? (envelope.data as T[]) : null;
}

/** The CMS brand story, or null when there is none (the built-in story is shown). */
export function brandStoryFrom<T>(body: unknown): T | null {
  return (dataOf(body) as T | undefined) ?? null;
}
