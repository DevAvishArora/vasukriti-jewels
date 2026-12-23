import { ShopContent } from '@/components/client/shop/shop-content';
import { productQuery, stateFromUrl } from '@/lib/shop-query';
import { getCategories, getProductPage } from '@/lib/storefront-data';

interface ShopPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** The URL's query as URLSearchParams (a repeated key keeps its first value, as the browser reads it). */
function toSearchParams(query: Record<string, string | string[] | undefined>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) params.append(key, first);
  }
  return params;
}

/**
 * The shop, rendered on the server with its first page of products, so the first product images
 * are in the HTML. Filtering, sorting and paging then run in the browser (ShopContent). The
 * categories are cached (lib/server-api.ts); when a read fails the shop loads it in the browser.
 */
export default async function ShopPage({ searchParams }: ShopPageProps) {
  const params = toSearchParams(await searchParams);
  const initial = stateFromUrl(params);
  const categories = await getCategories();
  const categoryId = initial.categorySlug
    ? categories?.find((category) => category.slug === initial.categorySlug)?._id
    : undefined;
  const query = productQuery(
    { categories: categoryId ? [categoryId] : [], minPrice: initial.minPrice, maxPrice: initial.maxPrice },
    categoryId ? null : initial.categorySlug,
    initial.sort,
    1
  );
  // The list is read fresh (not from Next's cache): its totals and stock change with every
  // order and edit, and the shop has always shown them as they are now
  const initialResult =
    query === null ? { products: [], totalPages: 1, totalProducts: 0 } : await getProductPage(query, { fresh: true });

  // A new URL (a menu link while already on the shop) starts the shop again from that URL
  return (
    <ShopContent
      key={params.toString()}
      initial={initial}
      categories={categories}
      initialResult={initialResult}
    />
  );
}
