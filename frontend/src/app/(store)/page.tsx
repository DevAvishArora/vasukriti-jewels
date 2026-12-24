import { LuxuryHero } from '@/components/client/home/luxury-hero';
import { CategoryCards } from '@/components/client/home/category-cards';
import { WhyChooseUs } from '@/components/client/home/why-choose-us';
import { NewArrivals } from '@/components/client/home/new-arrivals';
import { TrendingProducts } from '@/components/client/home/trending-products';
import { BrandStory } from '@/components/client/home/brand-story';
import { Occasions } from '@/components/client/home/occasions';
import { Budget } from '@/components/client/home/budget';
import type { Product } from '@/types';
import { Testimonials } from '@/components/client/home/testimonials';
import {
  getBrandStory,
  getCodOffered,
  getCategories,
  getHeroes,
  getProductPage,
  getWhyChooseUs,
  NEW_ARRIVALS_QUERY,
  TRENDING_QUERY,
} from '@/lib/storefront-data';

// The page is static and regenerated in the background at most every 5 minutes (a literal:
// Next reads it at build time; it matches REVALIDATE_SECONDS in lib/server-api.ts)
export const revalidate = 300;

/**
 * The home page, rendered on the server with every section's data, so the hero image is in the
 * HTML and starts loading at once. A section whose data the server could not read loads it in
 * the browser instead (its prop is undefined).
 */
export default async function Home() {
  const [heroes, categories, features, newArrivals, trending, brandStory, codOffered] = await Promise.all([
    getHeroes(),
    getCategories(),
    getWhyChooseUs(),
    getProductPage(NEW_ARRIVALS_QUERY),
    getProductPage(TRENDING_QUERY),
    getBrandStory(),
    getCodOffered(),
  ]);

  // Product photographs for the hero's arches and the occasion tiles: each photograph once (pieces
  // can share a photo), trending pieces first, never the hero's own image. Empty when neither list
  // could be read (the hero then uses its own images)
  const seen = new Set<string>((heroes ?? []).flatMap((hero) => (hero.images ?? []).map((image) => image.url)));
  const photos = [...(trending?.products ?? []), ...(newArrivals?.products ?? [])]
    .filter((product: Product) => {
      const url = product.images?.[0]?.url;
      if (!url || seen.has(url)) return false;
      seen.add(url);
      return true;
    })
    .map((product: Product) => ({ url: product.images[0].url, alt: product.images[0].alt || product.name }));

  return (
    <>
      <LuxuryHero initialHeroes={heroes} fallbackPhotos={photos} />
      <CategoryCards initialCategories={categories} />
      <TrendingProducts initialProducts={trending?.products} />
      <Occasions photos={photos.length > 3 ? [...photos.slice(2), ...photos].slice(0, 3) : photos} />
      <Budget />
      <NewArrivals initialProducts={newArrivals?.products?.slice(0, 4)} />
      <BrandStory initialData={brandStory} />
      <Testimonials />
      <WhyChooseUs initialFeatures={features} codOffered={codOffered} />
    </>
  );
}
