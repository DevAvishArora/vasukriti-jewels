import { ProductDetails } from '@/components/client/product/product-details';
import { getProduct, getRelatedProducts } from '@/lib/storefront-data';
import { categoryId } from '@/lib/product';
import type { Product } from '@/types';

interface ProductPageProps {
  params: Promise<{ slug: string }>;
}

// Each product page is rendered on its first visit, then kept and regenerated in the background
// at most every 5 minutes (a literal: Next reads it at build time; see lib/server-api.ts)
export const revalidate = 300;

/** No product is rendered at build time (the build does not depend on the API); see revalidate. */
export async function generateStaticParams(): Promise<{ slug: string }[]> {
  return [];
}

/**
 * A product, rendered on the server with its gallery, details and "You may also like", so the
 * main image is in the HTML. What the API could not give is loaded in the browser instead.
 */
export default async function ProductPage({ params }: ProductPageProps) {
  const { slug } = await params;
  const lookup = await getProduct(slug);

  let initialProduct: Product | null | undefined;
  let initialRelated: Product[] | undefined;
  if (lookup?.status === 'found') {
    initialProduct = lookup.product;
    const category = categoryId(lookup.product);
    initialRelated = category ? await getRelatedProducts(category, lookup.product._id) : [];
  } else if (lookup?.status === 'not-found') {
    initialProduct = null;
  }

  return <ProductDetails slug={slug} initialProduct={initialProduct} initialRelated={initialRelated} />;
}
