'use client';

import { useState, useEffect } from 'react';
import { ProductShowcase } from '@/components/emerald/product-showcase';
import axiosInstance from '@/lib/axios-instance';
import type { Product } from '@/types';
import { productPageFrom } from '@/lib/storefront-payloads';

interface TrendingProductsProps {
  /** The products as the server read them; undefined when it could not, and they load here. */
  readonly initialProducts?: Product[];
}

export function TrendingProducts({ initialProducts }: TrendingProductsProps) {
  const [products, setProducts] = useState<Product[]>(() => initialProducts ?? []);
  const [loading, setLoading] = useState(initialProducts === undefined);

  useEffect(() => {
    if (initialProducts !== undefined) return;
    const fetchTrendingProducts = async () => {
      try {
        // The same query the server sends (TRENDING_QUERY in lib/storefront-data.ts)
        const response = await axiosInstance.get('/products?limit=8&sort=-createdAt&isTrending=true');
        setProducts(productPageFrom<Product>(response.data).products);
      } catch (error) {
        console.error('Error fetching trending products:', error);
        setProducts([]);
      } finally {
        setLoading(false);
      }
    };

    fetchTrendingProducts();
  }, [initialProducts]);

  return (
    <ProductShowcase
      id="trending-heading"
      title="Trending now"
      products={products}
      loading={loading}
      showNewBadge={false}
      viewAll={{ href: '/shop', label: 'Shop the collection' }}
    />
  );
}
