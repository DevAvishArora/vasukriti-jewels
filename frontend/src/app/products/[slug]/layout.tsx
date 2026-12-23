import type { Metadata } from 'next';
import { API_URL } from '@/lib/api-config';

interface ProductLayoutProps {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}

interface ProductForMetadata {
  name: string;
  description?: string;
  shortDescription?: string;
  price: number;
  images?: { url: string; alt?: string }[];
}

/** The product as the API returns it, or null when it is missing, inactive or the API is down. */
async function fetchProduct(slug: string): Promise<ProductForMetadata | null> {
  try {
    const res = await fetch(`${API_URL}/products/${encodeURIComponent(slug)}`, { next: { revalidate: 300 } });
    if (!res.ok) return null;
    const body = await res.json();
    return body?.data?.product ?? body?.data ?? null;
  } catch {
    return null;
  }
}

/**
 * The page itself is a client component; its title and share preview (Open Graph, used by
 * WhatsApp and Facebook links from the Share menu) come from here, rendered on the server.
 */
export async function generateMetadata({ params }: ProductLayoutProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await fetchProduct(slug);
  if (!product) return { title: 'Vasukriti Jewels' };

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
