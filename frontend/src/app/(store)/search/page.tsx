'use client';

import { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { ProductCard } from '@/components/client/product/product-card';
import { ProductGridSkeleton } from '@/components/emerald/product-showcase';
import axiosInstance from '@/lib/axios';

interface Product {
  _id: string;
  name: string;
  slug: string;
  image: string;
  images: string[];
  price: number;
  discountPrice?: number;
  // null when the product's category was deleted or never linked
  category: {
    _id: string;
    name: string;
    slug: string;
  } | null;
  rating: number;
  reviewCount: number;
}

function SearchResults() {
  const searchParams = useSearchParams();
  const query = searchParams.get('q') || '';
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [totalCount, setTotalCount] = useState(0);

  useEffect(() => {
    async function fetchSearchResults() {
      if (!query) {
        setProducts([]);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      try {
        const response = await axiosInstance.get('/products', {
          params: {
            search: query,
            limit: 50,
          },
        });

        if (response.data.success) {
          setProducts(response.data.data.products || []);
          setTotalCount(response.data.data.pagination?.totalProducts || 0);
        }
      } catch (error) {
        console.error('Search error:', error);
        setProducts([]);
        setTotalCount(0);
      } finally {
        setIsLoading(false);
      }
    }

    fetchSearchResults();
  }, [query]);

  if (!query) {
    return (
      <div className="mx-auto max-w-md px-6 py-24 text-center">
        <span className="mx-auto mb-7 flex h-14 w-14 items-center justify-center rounded-full border border-gilt-500">
          <Search className="h-6 w-6 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
        </span>
        <h1 className="sf-page-title">Search for Jewelry</h1>
        <p className="mt-4 text-ink-muted">Use the search above to find a piece by its name, colour or kind.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-20 pt-10 sm:px-6 lg:px-16 lg:pt-14">
      <header className="mb-10 text-center lg:mb-14">
        <h1 className="sf-page-title">Search Results</h1>
        <div className="sf-ornament mt-5" aria-hidden="true">
          <i />
        </div>
        <p className="mt-4 text-ink-muted" aria-live="polite">
          {isLoading ? (
            'Searching...'
          ) : (
            <>
              {totalCount} {totalCount === 1 ? 'result' : 'results'} for &quot;<span className="text-jade-800">{query}</span>&quot;
            </>
          )}
        </p>
        <Link href="/shop" className="sf-link mt-4">
          Clear search
        </Link>
      </header>

      {isLoading && <ProductGridSkeleton count={8} />}

      {!isLoading && products.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:gap-6 md:grid-cols-3 lg:grid-cols-4">
          {products.map((product) => (
            <li key={product._id}>
              <ProductCard product={product as unknown as import('@/types/product').Product} />
            </li>
          ))}
        </ul>
      )}

      {!isLoading && products.length === 0 && (
        <div className="py-12 text-center">
          <div aria-hidden="true" className="sf-arch-frame mx-auto mb-8 h-36 w-24">
            <div className="sf-arch h-full bg-ivory-deep" />
          </div>
          <h2 className="font-display text-2xl text-jade-800">No products found</h2>
          <p className="mt-2 text-ink-muted">We couldn&apos;t find any products matching &quot;{query}&quot;</p>
          <p className="sf-eyebrow mb-4 mt-10">Try searching for</p>
          <div className="flex flex-wrap justify-center gap-2">
            {['Bangle', 'Earring', 'Enamel', 'Studs'].map((term) => (
              <Link
                key={term}
                href={`/search?q=${term.toLowerCase()}`}
                className="inline-flex min-h-11 items-center border border-rule bg-paper px-5 py-2 text-sm text-jade-800 transition-colors hover:border-gilt-500"
              >
                {term}
              </Link>
            ))}
          </div>
          <Link href="/shop" className="sf-btn sf-btn-jade mt-10">
            Browse All Products
          </Link>
        </div>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="min-h-[50vh]" aria-busy="true" />}>
      <SearchResults />
    </Suspense>
  );
}
