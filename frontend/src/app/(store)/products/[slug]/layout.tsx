import type { Metadata } from 'next';
import { getProduct } from '@/lib/storefront-data';

interface ProductLayoutProps {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}

/**
 * The product's title and share preview (Open Graph, used by WhatsApp and Facebook links from the
 * Share menu), rendered on the server. getProduct is shared with the page, so it is read once.
 */
export async function generateMetadata({ params }: ProductLayoutProps): Promise<Metadata> {
  const { slug } = await params;
  const lookup = await getProduct(slug);
  if (lookup?.status !== 'found') return { title: 'Vasukriti Jewels' };
  const { product } = lookup;

  const title = `${product.name} | Vasukriti Jewels`;
  const description = (product.shortDescription || product.description || '').slice(0, 160);
  const image = product.images?.[0]?.url;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: 'website',
      ...(image ? { images: [{ url: image, alt: product.images?.[0]?.alt || product.name }] } : {}),
    },
    twitter: { card: image ? 'summary_large_image' : 'summary', title, description },
  };
}

export default function ProductLayout({ children }: ProductLayoutProps) {
  return children;
}
