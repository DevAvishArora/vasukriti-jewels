import { cache } from 'react';
import { serverApiData, serverApiGet, type ServerApiOptions } from './server-api';
import {
  brandStoryFrom,
  categoriesFrom,
  heroesFrom,
  productFrom,
  productPageFrom,
  promoBarFrom,
  whyChooseUsFrom,
  type ProductPage,
} from './storefront-payloads';
import type { Category, Product } from '@/types';
import { pricingRulesFrom, type PublicSettings } from './pricing';
import type { HeroSection } from '@/components/client/home/luxury-hero';
import type { PromotionalBarData } from '@/components/client/promotional-bar';
import type { WhyChooseUsFeature } from '@/components/client/home/why-choose-us';
import type { BrandStoryData } from '@/components/client/home/brand-story';

/**
 * The storefront's data, read on the server (cached, see lib/server-api.ts).
 *
 * Every getter returns undefined when the API could not be read. Pages pass that through, and the
 * client component then loads the section itself, exactly as before server rendering. A defined
 * value, empty included, is what the API said and is shown as is.
 */

const read = async <T>(path: string, parse: (body: unknown) => T, options?: ServerApiOptions): Promise<T | undefined> => {
  const body = await serverApiData(path, options);
  return body === undefined ? undefined : parse(body);
};

export const getHeroes = () => read('/cms/hero/active', (body) => heroesFrom<HeroSection>(body));
export const getPromoBar = () => read('/cms/promotional-bar/active', (body) => promoBarFrom<PromotionalBarData>(body));
/** The categories the storefront offers: active, with at least one active product. */
export const getCategories = () => read('/categories?stocked=true', (body) => categoriesFrom<Category>(body));
export const getWhyChooseUs = () => read('/why-choose-us', (body) => whyChooseUsFrom<WhyChooseUsFeature>(body));
/**
 * Whether cash on delivery is offered (admin Settings, GET /settings/public), for the promotional
 * bar and the home page's promises. Undefined when the settings could not be read: then neither
 * claims it.
 */
export const getCodOffered = () =>
  read('/settings/public', (body) => pricingRulesFrom((body as { data?: PublicSettings } | null)?.data ?? null).codEnabled);
export const getBrandStory = () => read('/cms/brand-story', (body) => brandStoryFrom<BrandStoryData>(body));

/** The same query the New Arrivals section sends from the browser. */
export const NEW_ARRIVALS_QUERY = 'sortBy=createdAt&order=desc&limit=8';
export const TRENDING_QUERY = 'limit=8&sort=-createdAt&isTrending=true';

/** A page of products (cached for 5 minutes; `{ fresh: true }` for the shop's live list). */
export const getProductPage = (query: string, options?: ServerApiOptions): Promise<ProductPage<Product> | undefined> =>
  read(`/products?${query}`, (body) => productPageFrom<Product>(body), options);

export type ProductLookup = { status: 'found'; product: Product } | { status: 'not-found' };

/**
 * One product by slug: found, not found (404: missing or retired), or undefined when the API
 * could not be read. Read once per request: the page and its metadata share it.
 */
export const getProduct = cache(async (slug: string): Promise<ProductLookup | undefined> => {
  const response = await serverApiGet(`/products/${encodeURIComponent(slug)}`);
  if (!response) return undefined;
  if (response.status === 404) return { status: 'not-found' };
  if (response.status !== 200) return undefined;
  const product = productFrom<Product>(response.body);
  return product ? { status: 'found', product } : undefined;
});

/**
 * The other products of a category (up to 24): the product page picks its colourways from them
 * and shows up to four of the rest as "You may also like".
 */
export async function getRelatedProducts(category: string, productId: string): Promise<Product[] | undefined> {
  const page = await getProductPage(`category=${encodeURIComponent(category)}&limit=${RELATED_LIMIT}`);
  return page?.products.filter((p) => p._id !== productId);
}

/** How many products of the category the product page reads (server and browser alike). */
export const RELATED_LIMIT = 24;
