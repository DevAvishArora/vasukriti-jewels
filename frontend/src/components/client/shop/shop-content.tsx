'use client';

import { useState, useEffect, useRef, Fragment } from 'react';
import { ProductFilters } from '@/components/client/shop/product-filters';
import { ProductCard } from '@/components/client/product/product-card';
import { ProductGridSkeleton } from '@/components/emerald/product-showcase';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { SlidersHorizontal, X, Grid3x3, LayoutGrid } from 'lucide-react';
import axiosInstance from '@/lib/axios-instance';
import type { Category, Product } from '@/types';
import { m } from 'framer-motion';
import { PRICE_CEILING, productQuery, type ShopFilters, type ShopUrlState } from '@/lib/shop-query';
import { categoriesFrom, productPageFrom, type ProductPage } from '@/lib/storefront-payloads';

type FilterState = ShopFilters;

interface ShopContentProps {
  readonly initial: ShopUrlState;
  /**
   * What the server read for this URL (app/(store)/shop/page.tsx). Each is undefined when the
   * server could not read it; the shop then loads it here, as it did before server rendering.
   */
  readonly categories?: Category[];
  readonly initialResult?: ProductPage<Product>;
}

/** The URL's category as an id, when the categories are known and one has that slug. */
const categoryIdFor = (slug: string | null, categories?: Category[]) =>
  slug ? categories?.find((cat) => cat.slug === slug)?._id : undefined;

export function ShopContent({ initial, categories, initialResult }: ShopContentProps) {
  const initialCategoryId = categoryIdFor(initial.categorySlug, categories);
  const [products, setProducts] = useState<Product[]>(() => initialResult?.products ?? []);
  const [loading, setLoading] = useState(initialResult === undefined);
  const [filters, setFilters] = useState<FilterState>({
    categories: initialCategoryId ? [initialCategoryId] : [],
    minPrice: initial.minPrice,
    maxPrice: initial.maxPrice,
  });
  // A category from the URL is sent by slug (the API resolves it) until its id is known, so
  // the first request is already filtered: no unfiltered list can arrive after the filtered one
  const [categorySlug, setCategorySlug] = useState<string | null>(initialCategoryId ? null : initial.categorySlug);
  const [sort, setSort] = useState(initial.sort);
  const [gridCols, setGridCols] = useState<'3' | '4'>('4');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(initialResult?.totalPages ?? 1);
  const [totalProducts, setTotalProducts] = useState(initialResult?.totalProducts ?? 0);
  // A failed load is not an empty shop: say so and offer a retry
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // The server already rendered the first page: the first run of the load effect has nothing to do
  const serverRendered = useRef(initialResult !== undefined);
  // Results the browser loaded fade in; the server-rendered ones are shown as they arrive
  const [fadeIn, setFadeIn] = useState(initialResult === undefined);

  // Tick the URL's category in the filter list once the categories are known (when the server
  // could not read them)
  useEffect(() => {
    if (!initial.categorySlug || categories !== undefined) return;
    let active = true;
    axiosInstance
      .get('/categories?stocked=true')
      .then((response) => {
        const loaded = categoriesFrom<{ _id: string; slug: string }>(response.data);
        const category = loaded.find((cat) => cat.slug === initial.categorySlug);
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
  }, [initial.categorySlug, categories]);

  useEffect(() => {
    if (serverRendered.current) {
      serverRendered.current = false;
      return;
    }
    let active = true;
    const loadProducts = async () => {
      const query = productQuery(filters, categorySlug, sort, page);
      if (query === null) {
        setProducts([]);
        setTotalPages(1);
        setTotalProducts(0);
        setLoading(false);
        return;
      }
      try {
        setLoading(true);
        setLoadFailed(false);
        const response = await axiosInstance.get(`/products?${query}`);
        if (!active) return;
        const result = productPageFrom<Product>(response.data);
        setProducts(result.products);
        setTotalPages(result.totalPages);
        setTotalProducts(result.totalProducts);
      } catch {
        if (!active) return;
        setProducts([]);
        setTotalProducts(0);
        setLoadFailed(true);
      } finally {
        if (active) {
          setLoading(false);
          setFadeIn(true);
        }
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

  const urlCategory = categories?.find((cat) => cat.slug === initial.categorySlug);
  const pageButton = 'min-w-11 h-11 px-3 inline-flex items-center justify-center border text-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-20 pt-6 sm:px-6 sm:pt-10 lg:px-16 lg:pt-14">
      {/* Header: compact on a phone, so the first pieces show without scrolling */}
      <header className="mb-6 text-center sm:mb-10 lg:mb-14">
        <h1 className="sf-page-title">Shop</h1>
        <div className="sf-ornament mt-3 sm:mt-5" aria-hidden="true">
          <i />
        </div>
        <p className="mx-auto mt-3 max-w-xl text-[0.95rem] leading-relaxed text-ink-muted sm:mt-5 sm:text-base">
          {urlCategory?.description || 'Handcrafted enamel and gold-tone jewellery, chosen for colour. Every price includes GST.'}
        </p>
      </header>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[250px_minmax(0,1fr)] lg:gap-12">
        {/* Desktop Filters Sidebar */}
        <aside className="hidden lg:block" aria-label="Filters">
          <div className="sticky top-8">
            <ProductFilters
              filters={filters}
              onFilterChange={handleFilterChange}
              onClearFilters={clearFilters}
              maxPrice={PRICE_CEILING}
              categories={categories}
            />
          </div>
        </aside>

        <div>
          {/* Toolbar */}
          {/* A phone: Filters and Sort side by side as two equal buttons, the count under them */}
          <div className="mb-5 grid grid-cols-2 items-center gap-x-3 gap-y-2 border-y border-rule py-3 sm:mb-6 sm:flex sm:flex-wrap sm:justify-between">
            <div className="contents sm:flex sm:items-center sm:gap-4">
              {/* Phone filters */}
              <Sheet>
                <SheetTrigger asChild>
                  <button type="button" className="sf-btn sf-btn-line sf-btn-sm w-full sm:w-auto lg:hidden">
                    <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.4} aria-hidden="true" />
                    Filters
                    {hasActiveFilters && (
                      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-jade-800 px-1 font-body text-xs tracking-normal text-ivory">
                        {activeFilterCount}
                      </span>
                    )}
                  </button>
                </SheetTrigger>
                <SheetContent side="left" className="sf w-[86%] max-w-sm gap-0 overflow-y-auto border-r-0 bg-ivory p-0">
                  <SheetTitle className="sr-only">Filters</SheetTitle>
                  <div className="px-6 pb-10 pt-14">
                    <ProductFilters
                      filters={filters}
                      onFilterChange={handleFilterChange}
                      onClearFilters={clearFilters}
                      maxPrice={PRICE_CEILING}
                      categories={categories}
                    />
                  </div>
                </SheetContent>
              </Sheet>

              <span className="order-last col-span-2 whitespace-nowrap font-label text-xs uppercase tracking-[0.18em] text-ink-muted sm:order-none" aria-live="polite">
                {loading ? 'Loading…' : loadFailed ? '' : `${totalProducts} ${totalProducts === 1 ? 'product' : 'products'}`}
              </span>
            </div>

            {/* min-w-0: the sort shares the row with Filters on a phone without widening the page
                (it once pushed the shop wider than the screen, and the phone zoomed it out) */}
            <div className="flex min-w-0 items-center gap-3 sm:w-auto">
              <div className="hidden items-center border border-rule md:flex" role="group" aria-label="Cards per row">
                <button
                  type="button"
                  aria-label="Show 3 per row"
                  aria-pressed={gridCols === '3'}
                  onClick={() => setGridCols('3')}
                  className={`flex h-11 w-11 items-center justify-center transition-colors ${gridCols === '3' ? 'bg-jade-800 text-ivory' : 'text-ink-muted hover:text-jade-800'}`}
                >
                  <Grid3x3 className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Show 4 per row"
                  aria-pressed={gridCols === '4'}
                  onClick={() => setGridCols('4')}
                  className={`flex h-11 w-11 items-center justify-center transition-colors ${gridCols === '4' ? 'bg-jade-800 text-ivory' : 'text-ink-muted hover:text-jade-800'}`}
                >
                  <LayoutGrid className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
                </button>
              </div>

              <Select value={sort} onValueChange={changeSort}>
                <SelectTrigger
                  aria-label="Sort products"
                  className="h-11! w-full min-w-0 sm:w-[190px] rounded-none border-rule bg-paper font-label text-xs uppercase tracking-[0.1em] sm:tracking-[0.14em] text-jade-800 shadow-none focus-visible:ring-jade-800/20 [&>span]:truncate"
                >
                  <SelectValue placeholder="Sort by" />
                </SelectTrigger>
                <SelectContent className="sf">
                  <SelectItem value="-createdAt">Newest First</SelectItem>
                  <SelectItem value="createdAt">Oldest First</SelectItem>
                  <SelectItem value="price">Price: Low to High</SelectItem>
                  <SelectItem value="-price">Price: High to Low</SelectItem>
                  <SelectItem value="name">Name: A to Z</SelectItem>
                  <SelectItem value="-name">Name: Z to A</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Active filters */}
          {hasActiveFilters && (
            <div className="mb-6 flex flex-wrap items-center gap-2">
              <span className="font-label text-xs uppercase tracking-[0.18em] text-ink-muted">Active filters</span>
              {filters.categories.length > 0 && (
                <span className="inline-flex items-center gap-1 border border-gilt-500 bg-paper py-1 pl-3 pr-1 text-sm text-jade-800">
                  {filters.categories.length} {filters.categories.length === 1 ? 'Category' : 'Categories'}
                  <button
                    type="button"
                    aria-label="Remove category filter"
                    onClick={() => handleFilterChange({ ...filters, categories: [] })}
                    className="-my-2 flex h-11 w-11 items-center justify-center hover:text-ruby"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.4} aria-hidden="true" />
                  </button>
                </span>
              )}
              {hasPriceFilter && (
                <span className="inline-flex items-center gap-1 border border-gilt-500 bg-paper py-1 pl-3 pr-1 text-sm text-jade-800">
                  <span>
                    ₹{filters.minPrice.toLocaleString('en-IN')} - ₹{filters.maxPrice.toLocaleString('en-IN')}
                  </span>
                  <button
                    type="button"
                    aria-label="Remove price filter"
                    onClick={() => handleFilterChange({ ...filters, minPrice: 0, maxPrice: PRICE_CEILING })}
                    className="-my-2 flex h-11 w-11 items-center justify-center hover:text-ruby"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.4} aria-hidden="true" />
                  </button>
                </span>
              )}
              <button onClick={clearFilters} className="sf-link ml-1">
                Clear All
              </button>
            </div>
          )}

          {loading && <ProductGridSkeleton count={8} />}

          {!loading && loadFailed && (
            <div role="alert" className="sf-panel px-6 py-16 text-center">
              <h2 className="font-display text-2xl text-jade-800">We could not load the products</h2>
              <p className="mt-2 text-ink-muted">Check your connection and try again.</p>
              <button onClick={() => setReloadKey((key) => key + 1)} className="sf-btn sf-btn-line mt-8">
                Try again
              </button>
            </div>
          )}

          {!loading && !loadFailed && products.length === 0 && (
            <div className="px-6 py-16 text-center">
              <div aria-hidden="true" className="sf-arch-frame mx-auto mb-8 h-36 w-24">
                <div className="sf-arch h-full bg-ivory-deep" />
              </div>
              <h2 className="font-display text-2xl text-jade-800">No products found</h2>
              <p className="mt-2 text-ink-muted">Nothing matches these filters yet. Try a wider price range or another category.</p>
              <button onClick={clearFilters} className="sf-btn sf-btn-jade mt-8">
                Clear All Filters
              </button>
            </div>
          )}

          {!loading && products.length > 0 && (
            <>
              <m.ul
                initial={fadeIn ? { opacity: 0, y: 12 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                className={`grid grid-cols-2 gap-3 sm:gap-6 ${gridCols === '3' ? 'md:grid-cols-3' : 'md:grid-cols-3 xl:grid-cols-4'}`}
              >
                {products.map((product, index) => (
                  <li key={product._id}>
                    {/* The first row (two cards on a phone) is above the fold: its images load first */}
                    <ProductCard
                      product={product}
                      preload={index < 2}
                      sizes={gridCols === '3' ? '(max-width: 767px) 46vw, 30vw' : '(max-width: 767px) 46vw, (max-width: 1279px) 30vw, 260px'}
                    />
                  </li>
                ))}
              </m.ul>

              {totalPages > 1 && (
                <nav aria-label="Pagination" className="mt-14 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    className={`${pageButton} border-rule px-4 font-label text-xs uppercase tracking-[0.16em] text-jade-800 hover:border-jade-800`}
                    onClick={() => changePage(Math.max(1, page - 1))}
                    disabled={page === 1}
                  >
                    Previous
                  </button>
                  <div className="flex items-center gap-1">
                    {Array.from({ length: totalPages }, (_, i) => i + 1)
                      .filter((p) => p === 1 || p === totalPages || (p >= page - 1 && p <= page + 1))
                      .map((p, index, array) => (
                        <Fragment key={p}>
                          {index > 0 && array[index - 1] !== p - 1 && <span className="px-2 text-ink-muted">…</span>}
                          <button
                            type="button"
                            onClick={() => changePage(p)}
                            aria-current={page === p ? 'page' : undefined}
                            className={`${pageButton} ${page === p ? 'border-jade-800 bg-jade-800 text-ivory' : 'border-rule text-jade-800 hover:border-jade-800'}`}
                          >
                            {p}
                          </button>
                        </Fragment>
                      ))}
                  </div>
                  <button
                    type="button"
                    className={`${pageButton} border-rule px-4 font-label text-xs uppercase tracking-[0.16em] text-jade-800 hover:border-jade-800`}
                    onClick={() => changePage(Math.min(totalPages, page + 1))}
                    disabled={page === totalPages}
                  >
                    Next
                  </button>
                </nav>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
