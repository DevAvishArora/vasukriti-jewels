'use client';

import { useState, useEffect } from 'react';
import { ProductShowcase } from '@/components/emerald/product-showcase';
import axiosInstance from '@/lib/axios';
import type { Product } from '@/types/product';
import { productPageFrom } from '@/lib/storefront-payloads';

interface NewArrivalsProps {
  /** The products as the server read them; undefined when it could not, and they load here. */
  readonly initialProducts?: Product[];
}

export function NewArrivals({ initialProducts }: NewArrivalsProps) {
  const [products, setProducts] = useState<Product[]>(() => initialProducts ?? []);
  const [loading, setLoading] = useState(initialProducts === undefined);

  useEffect(() => {
    if (initialProducts !== undefined) return;
    const fetchNewArrivals = async () => {
      try {
        // The same query the server sends (NEW_ARRIVALS_QUERY in lib/storefront-data.ts)
        const response = await axiosInstance.get('/products', {
          params: {
            sortBy: 'createdAt',
            order: 'desc',
            limit: 8,
          },
        });

        if (response.data.success) {
          setProducts(productPageFrom<Product>(response.data).products.slice(0, 4));
        }
      } catch (error) {
        console.error('Failed to fetch new arrivals:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchNewArrivals();
  }, [initialProducts]);

  return (
    <ProductShowcase
      id="new-arrivals-heading"
      title="New arrivals"
      products={products}
      loading={loading}
      showNewBadge={true}
      viewAll={{ href: '/shop?sort=-createdAt', label: 'View all new arrivals' }}
    />
  );
}
