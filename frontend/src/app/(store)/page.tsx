import { LuxuryHero } from '@/components/client/home/luxury-hero';
import { CategoryCards } from '@/components/client/home/category-cards';
import { WhyChooseUs } from '@/components/client/home/why-choose-us';
import { NewArrivals } from '@/components/client/home/new-arrivals';
import { TrendingProducts } from '@/components/client/home/trending-products';
import { BrandStory } from '@/components/client/home/brand-story';
import { Newsletter } from '@/components/client/home/newsletter';
import { Testimonials } from '@/components/client/home/testimonials';
import {
  getBrandStory,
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
  const [heroes, categories, features, newArrivals, trending, brandStory] = await Promise.all([
    getHeroes(),
    getCategories(),
    getWhyChooseUs(),
    getProductPage(NEW_ARRIVALS_QUERY),
    getProductPage(TRENDING_QUERY),
    getBrandStory(),
  ]);

  return (
    <>
      <LuxuryHero initialHeroes={heroes} />
      <CategoryCards initialCategories={categories} />
      <WhyChooseUs initialFeatures={features} />
      <NewArrivals initialProducts={newArrivals?.products} />
      <TrendingProducts initialProducts={trending?.products} />
      <BrandStory initialData={brandStory} />
      <Newsletter />
      <Testimonials />
    </>
  );
}
