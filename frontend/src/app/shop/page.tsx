'use client';

import { useState, useEffect, Suspense, Fragment } from 'react';
import { useSearchParams } from 'next/navigation';
import { ClientLayout } from '@/components/client/client-layout';
import { ProductFilters } from '@/components/client/shop/product-filters';
import { ProductCard } from '@/components/client/product/product-card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { SlidersHorizontal, X, Grid3x3, LayoutGrid } from 'lucide-react';
import axiosInstance from '@/lib/axios-instance';
import type { Product } from '@/types';
import { motion } from 'framer-motion';

interface FilterState {
  categories: string[];
  minPrice: number;
  maxPrice: number;
}

const PRICE_CEILING = 5000;
const SORTS = new Set(['-createdAt', 'createdAt', 'price', '-price', 'name', '-name', '-rating.average']);

/** The shop's starting state from the URL: ?category=<slug>, ?minPrice, ?maxPrice, ?sort or ?sortBy&order. */
function stateFromUrl(params: URLSearchParams) {
  const number = (name: string) => {
    const value = Number(params.get(name));
    return Number.isFinite(value) && value > 0 ? value : undefined;
  };
  let sort = params.get('sort') || '-createdAt';
  const sortBy = params.get('sortBy');
  if (sortBy) sort = `${params.get('order') === 'asc' ? '' : '-'}${sortBy}`;
  return {
    categorySlug: params.get('category') || null,
    minPrice: number('minPrice') ?? 0,
    maxPrice: number('maxPrice') ?? PRICE_CEILING,
    sort: SORTS.has(sort) ? sort : '-createdAt',
  };
}

function ShopContent({ initial }: { initial: ReturnType<typeof stateFromUrl> }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<FilterState>({
    categories: [],
    minPrice: initial.minPrice,
    maxPrice: initial.maxPrice,
  });
  // A category from the URL is sent by slug (the API resolves it) until its id is known, so
  // the first request is already filtered: no unfiltered list can arrive after the filtered one
  const [categorySlug, setCategorySlug] = useState<string | null>(initial.categorySlug);
  const [sort, setSort] = useState(initial.sort);
  const [gridCols, setGridCols] = useState<'3' | '4'>('4');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalProducts, setTotalProducts] = useState(0);
  // A failed load is not an empty shop: say so and offer a retry
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // Tick the URL's category in the filter list once the categories are known
  useEffect(() => {
    if (!initial.categorySlug) return;
    let active = true;
    axiosInstance
      .get('/categories')
      .then((response) => {
        const categories: Array<{ _id: string; slug: string }> = response.data.data.categories || [];
        const category = categories.find((cat) => cat.slug === initial.categorySlug);
        if (active && category) {
          setFilters((prev) => ({ ...prev, categories: [category._id] }));
          setCategorySlug(null);
        }
      })
      .catch(() => {
        // Keep filtering by slug; only the checkbox is not ticked
      });
    return () => {
      active = false;
    };
  }, [initial.categorySlug]);

  useEffect(() => {
    let active = true;
    const loadProducts = async () => {
      // A maximum of 0 matches nothing (the API reads maxPrice=0 as "no maximum")
      if (filters.maxPrice <= 0) {
        setProducts([]);
        setTotalPages(1);
        setTotalProducts(0);
        setLoading(false);
        return;
      }
      try {
        setLoading(true);
        setLoadFailed(false);
        const params = new URLSearchParams({
          page: page.toString(),
          limit: '12',
          sort,
        });

        if (filters.categories.length > 0) {
          params.append('category', filters.categories.join(','));
        } else if (categorySlug) {
          params.append('category', categorySlug);
        }
        if (filters.minPrice > 0) {
          params.append('minPrice', filters.minPrice.toString());
        }
        if (filters.maxPrice < PRICE_CEILING) {
          params.append('maxPrice', filters.maxPrice.toString());
        }

        const response = await axiosInstance.get(`/products?${params}`);
        if (!active) return;
        const data = response.data.data;
        const productList = Array.isArray(data) ? data : (data?.products || []);

        setProducts(productList);
        setTotalPages(data?.pagination?.totalPages || 1);
        setTotalProducts(data?.pagination?.totalProducts ?? data?.pagination?.total ?? productList.length);
      } catch {
        if (!active) return;
        setProducts([]);
        setTotalProducts(0);
        setLoadFailed(true);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadProducts();
    return () => {
      active = false;
    };
  }, [filters, sort, page, categorySlug, reloadKey]);

  const changePage = (next: number) => {
    setPage(next);
    globalThis.window?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const changeSort = (value: string) => {
    setSort(value);
    setPage(1);
  };

  const handleFilterChange = (newFilters: FilterState) => {
    setFilters(newFilters);
    setCategorySlug(null);
    setPage(1); // Reset to first page when filters change
  };

  const clearFilters = () => {
    setCategorySlug(null);
    setFilters({
      categories: [],
      minPrice: 0,
      maxPrice: PRICE_CEILING,
    });
    setPage(1);
  };

  const hasActiveFilters =
    filters.categories.length > 0 ||
    filters.minPrice > 0 ||
    filters.maxPrice < PRICE_CEILING;
  const hasPriceFilter = filters.minPrice > 0 || filters.maxPrice < PRICE_CEILING;
  const activeFilterCount = filters.categories.length + (hasPriceFilter ? 1 : 0);

  return (
    <ClientLayout>
      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-12"
        >
          <h1 className="text-3xl font-light text-gray-900 mb-2 tracking-wide">Shop</h1>
          <p className="text-sm text-gray-500 font-light">Discover our collection</p>
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
          {/* Desktop Filters Sidebar */}
          <aside className="hidden lg:block">
            <div className="sticky top-24">
              <ProductFilters
                filters={filters}
                onFilterChange={handleFilterChange}
                onClearFilters={clearFilters}
                maxPrice={PRICE_CEILING}
              />
            </div>
          </aside>

          {/* Main Content */}
          <div className="lg:col-span-3">
            {/* Toolbar */}
            <div className="flex items-center justify-between mb-6 pb-6 border-b border-gray-100">
              <div className="flex items-center gap-4">
                {/* Mobile Filter Button */}
                <Sheet>
                  <SheetTrigger asChild>
                    <Button variant="outline" size="sm" className="lg:hidden border-gray-200 text-xs uppercase tracking-wider font-light">
                      <SlidersHorizontal className="h-3 w-3 mr-2" />
                      Filters
                      {hasActiveFilters && (
                        <span className="ml-2 text-white text-xs w-5 h-5 flex items-center justify-center" style={{ backgroundColor: '#7e1219' }}>
                          {activeFilterCount}
                        </span>
                      )}
                    </Button>
                  </SheetTrigger>
                  <SheetContent side="left" className="w-80 overflow-y-auto bg-white">
                    <div className="mt-8">
                      <ProductFilters
                        filters={filters}
                        onFilterChange={handleFilterChange}
                        onClearFilters={clearFilters}
                        maxPrice={PRICE_CEILING}
                      />
                    </div>
                  </SheetContent>
                </Sheet>

                {/* Results Count */}
                <span className="text-xs text-gray-500 uppercase tracking-wider font-light">
                  {loading ? 'Loading...' : loadFailed ? '' : `${totalProducts} ${totalProducts === 1 ? 'product' : 'products'}`}
                </span>
              </div>

              <div className="flex items-center gap-3">
                {/* Grid Toggle - Desktop Only */}
                <div className="hidden md:flex items-center gap-1 border border-gray-200 p-1">
                  <button
                    type="button"
                    aria-label="Show 3 per row"
                    aria-pressed={gridCols === '3'}
                    onClick={() => setGridCols('3')}
                    className={`p-1.5 transition-colors ${
                      gridCols === '3'
                        ? 'bg-gray-100 text-gray-900'
                        : 'text-gray-400 hover:text-gray-600'
                    }`}
                  >
                    <Grid3x3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Show 4 per row"
                    aria-pressed={gridCols === '4'}
                    onClick={() => setGridCols('4')}
                    className={`p-1.5 transition-colors ${
                      gridCols === '4'
                        ? 'bg-gray-100 text-gray-900'
                        : 'text-gray-400 hover:text-gray-600'
                    }`}
                  >
                    <LayoutGrid className="h-4 w-4" />
                  </button>
                </div>

                {/* Sort Dropdown */}
                <Select value={sort} onValueChange={changeSort}>
                  <SelectTrigger aria-label="Sort products" className="w-[180px] border-gray-200 text-xs uppercase tracking-wider font-light">
                    <SelectValue placeholder="Sort by" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="-createdAt" className="text-xs">Newest First</SelectItem>
                    <SelectItem value="createdAt" className="text-xs">Oldest First</SelectItem>
                    <SelectItem value="price" className="text-xs">Price: Low to High</SelectItem>
                    <SelectItem value="-price" className="text-xs">Price: High to Low</SelectItem>
                    <SelectItem value="name" className="text-xs">Name: A to Z</SelectItem>
                    <SelectItem value="-name" className="text-xs">Name: Z to A</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Active Filters Chips */}
            {hasActiveFilters && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex flex-wrap items-center gap-2 mb-6"
              >
                <span className="text-xs text-gray-500 uppercase tracking-wider font-light">Active Filters:</span>
                {filters.categories.length > 0 && (
                  <div className="flex items-center gap-1 px-3 py-1 bg-gray-100 text-gray-700 text-xs font-light">
                    <span>{filters.categories.length} Categories</span>
                    <button
                      type="button"
                      aria-label="Remove category filter"
                      onClick={() =>
                        handleFilterChange({ ...filters, categories: [] })
                      }
                      className="ml-1 hover:text-gray-900"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                )}
                {(filters.minPrice > 0 || filters.maxPrice < PRICE_CEILING) && (
                  <div className="flex items-center gap-1 px-3 py-1 bg-gray-100 text-gray-700 text-xs font-light">
                    <span>
                      ₹{filters.minPrice.toLocaleString('en-IN')} - ₹
                      {filters.maxPrice.toLocaleString('en-IN')}
                    </span>
                    <button
                      type="button"
                      aria-label="Remove price filter"
                      onClick={() =>
                        handleFilterChange({
                          ...filters,
                          minPrice: 0,
                          maxPrice: PRICE_CEILING,
                        })
                      }
                      className="ml-1 hover:text-gray-900"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                )}
                <button
                  onClick={clearFilters}
                  className="text-xs text-gray-500 hover:text-gray-900 font-light uppercase tracking-wider"
                >
                  Clear All
                </button>
              </motion.div>
            )}

            {/* Products Grid */}
            {loading && (
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-6">
                {Array.from({ length: 12 }, (_, i) => `skeleton-${i}`).map((id) => (
                  <div
                    key={id}
                    className="bg-gray-100 rounded-xl animate-pulse"
                    style={{ aspectRatio: '3/4' }}
                  />
                ))}
              </div>
            )}

            {!loading && loadFailed && (
              <div role="alert" className="text-center py-16">
                <h3 className="text-xl font-light text-gray-900 mb-2">We could not load the products</h3>
                <p className="text-sm text-gray-500 mb-8 font-light">Check your connection and try again.</p>
                <Button
                  onClick={() => setReloadKey((key) => key + 1)}
                  variant="outline"
                  className="border-gray-200 text-xs uppercase tracking-wider font-light"
                >
                  Try again
                </Button>
              </div>
            )}

            {!loading && !loadFailed && products.length === 0 && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="text-center py-16"
              >
                <div className="inline-block p-6 bg-gray-50 mb-6">
                  <SlidersHorizontal className="h-12 w-12 text-gray-300" />
                </div>
                <h3 className="text-xl font-light text-gray-900 mb-2">
                  No products found
                </h3>
                <p className="text-sm text-gray-500 mb-8 font-light">
                  Try adjusting your filters
                </p>
                <Button 
                  onClick={clearFilters} 
                  variant="outline"
                  className="border-gray-200 text-xs uppercase tracking-wider font-light"
                >
                  Clear All Filters
                </Button>
              </motion.div>
            )}

            {!loading && products.length > 0 && (
              <>
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className={`grid gap-6 ${
                    gridCols === '3'
                      ? 'grid-cols-2 md:grid-cols-3'
                      : 'grid-cols-2 md:grid-cols-3 xl:grid-cols-4'
                  }`}
                >
                  {products.map((product) => (
                    <ProductCard key={product._id} product={product} />
                  ))}
                </motion.div>

                {/* Pagination */}
                {totalPages > 1 && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="flex items-center justify-center gap-2 mt-12"
                  >
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => changePage(Math.max(1, page - 1))}
                      disabled={page === 1}
                    >
                      Previous
                    </Button>
                    <div className="flex items-center gap-1">
                      {Array.from({ length: totalPages }, (_, i) => i + 1)
                        .filter(
                          (p) =>
                            p === 1 ||
                            p === totalPages ||
                            (p >= page - 1 && p <= page + 1)
                        )
                        .map((p, index, array) => (
                          <Fragment key={p}>
                            {index > 0 && array[index - 1] !== p - 1 && (
                              <span key={`ellipsis-${p}`} className="px-2 text-gray-400">
                                ...
                              </span>
                            )}
                            <Button
                              variant={page === p ? 'default' : 'outline'}
                              size="sm"
                              onClick={() => changePage(p)}
                              className={
                                page === p
                                  ? 'text-white'
                                  : 'border-gray-200'
                              }
                              style={page === p ? { backgroundColor: '#7e1219' } : undefined}
                            >
                              {p}
                            </Button>
                          </Fragment>
                        ))}
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => changePage(Math.min(totalPages, page + 1))}
                      disabled={page === totalPages}
                    >
                      Next
                    </Button>
                  </motion.div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </ClientLayout>
  );
}

/** Starts the shop again from the URL whenever it changes (a menu link while already on /shop). */
function ShopFromUrl() {
  const searchParams = useSearchParams();
  const key = searchParams.toString();
  return <ShopContent key={key} initial={stateFromUrl(new URLSearchParams(key))} />;
}

export default function ShopPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Loading...</div>}>
      <ShopFromUrl />
    </Suspense>
  );
}
