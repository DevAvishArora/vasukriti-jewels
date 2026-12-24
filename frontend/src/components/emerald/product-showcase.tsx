import Link from 'next/link';
import type { Product } from '@/types';
import { ProductCard } from '@/components/client/product/product-card';
import { SectionHeading } from './section-heading';

/** Arched card skeletons, the same size as the cards they stand in for (no shift when they arrive). */
export function ProductGridSkeleton({ count = 4 }: { readonly count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-6 md:grid-cols-3 lg:grid-cols-4" aria-busy="true" aria-label="Loading pieces">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="border border-rule bg-paper p-2.5 pb-4 sm:p-3.5 sm:pb-5">
          <div className="sf-arch sf-skeleton aspect-[4/5]" />
          <div className="sf-skeleton mx-auto mt-4 h-4 w-3/4" />
          <div className="sf-skeleton mx-auto mt-2 h-4 w-1/3" />
        </div>
      ))}
    </div>
  );
}

/**
 * A titled grid of product cards with an optional "view all" link: the home page's New
 * arrivals and Trending sections. Renders nothing when there are no products to show.
 */
export function ProductShowcase({
  title,
  eyebrow,
  products,
  loading,
  viewAll,
  showNewBadge,
  id,
}: {
  readonly title: string;
  readonly eyebrow?: string;
  readonly products: Product[];
  readonly loading: boolean;
  readonly viewAll?: { href: string; label: string };
  readonly showNewBadge?: boolean;
  readonly id: string;
}) {
  if (!loading && products.length === 0) return null;
  return (
    <section aria-labelledby={id} className="mx-auto max-w-[1440px] px-4 pt-20 sm:px-6 lg:px-16 lg:pt-24">
      <SectionHeading id={id} title={title} eyebrow={eyebrow} />
      <div className="mt-10 lg:mt-12">
        {loading ? (
          <ProductGridSkeleton />
        ) : (
          <ul className="sf-grid-odd sf-reveal-stagger grid grid-cols-2 gap-3 sm:gap-6 md:grid-cols-3 lg:grid-cols-[repeat(auto-fit,minmax(220px,302px))] lg:justify-center">
            {products.map((product, index) => (
              <li key={product._id} style={{ '--i': index % 4 } as React.CSSProperties}>
                <ProductCard product={product} showNewBadge={showNewBadge} />
              </li>
            ))}
          </ul>
        )}
      </div>
      {viewAll && !loading && (
        <div className="mt-10 text-center">
          <Link href={viewAll.href} className="sf-btn sf-btn-line">
            {viewAll.label}
          </Link>
        </div>
      )}
    </section>
  );
}
