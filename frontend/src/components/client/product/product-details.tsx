'use client';

import { useState, useEffect, Suspense, lazy } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import { ProductImageGallery } from '@/components/client/product/product-image-gallery';
import { ProductCard } from '@/components/client/product/product-card';
import { Heart, Minus, Plus, ShoppingBag, Truck, Award, ChevronRight, Share2, Lock, Banknote } from 'lucide-react';
import { m } from 'framer-motion';
import { useCartStore } from '@/store/cart-store';
import { useWishlistStore } from '@/store/wishlist-store';
import axiosInstance from '@/lib/axios-instance';
import type { Product } from '@/types';
import { toast } from 'sonner';
import Link from 'next/link';
import { announceAddToCart } from '@/lib/cart-feedback';
import { categoryId, categoryName, colourwaysOf, remainingStock } from '@/lib/product';
import { errorStatus } from '@/lib/api-error';
import { useStoreSettings } from '@/hooks/use-store-settings';
import { freeShippingLine, priceDisplayOf } from '@/lib/pricing';
import { deliveryRange } from '@/lib/delivery';
import { DeliveryCheckLine } from '@/components/client/product/delivery-check';
import type { DeliveryCheck } from '@/lib/shipping';
import { productFrom, productPageFrom } from '@/lib/storefront-payloads';
import { loaderFor } from '@/lib/image-loader';
import { Ornament } from '@/components/emerald/section-heading';

// An uploaded 3D model (GLB), when the product has one
const Product3DViewer = lazy(() => import('@/components/product/Product3DViewer'));

// The reviews (with the review form and its validation library) load when their tab is opened
const ProductReviews = dynamic(
  () => import('@/components/product/product-reviews').then((mod) => mod.ProductReviews),
  { loading: () => <div className="sf-skeleton h-32" aria-busy="true" /> }
);

/** How many products of the category the page reads (lib/storefront-data.ts RELATED_LIMIT). */
const RELATED_LIMIT = 24;

interface ProductDetailsProps {
  readonly slug: string;
  /**
   * What the server read (app/(store)/products/[slug]/page.tsx): the product, null when the API
   * said there is none, undefined when it could not be read (the page then loads it here).
   */
  readonly initialProduct?: Product | null;
  /** The category's other products, as the server read them; undefined when they load here. */
  readonly initialRelated?: Product[];
}

const ICON = { strokeWidth: 1.4, 'aria-hidden': true } as const;
const inr = (amount: number) => `₹${amount.toLocaleString('en-IN')}`;

type Tab = 'description' | 'specifications' | 'care' | 'reviews';
const TABS: { id: Tab; label: string }[] = [
  { id: 'description', label: 'Description' },
  { id: 'specifications', label: 'Specifications' },
  { id: 'care', label: 'Care & Precautions' },
  { id: 'reviews', label: 'Reviews' },
];

export function ProductDetails({ slug, initialProduct, initialRelated }: ProductDetailsProps) {
  const addItem = useCartStore((state) => state.addItem);
  const cartItems = useCartStore((state) => state.items);
  const { rules, codOffered, loading: settingsLoading, settings } = useStoreSettings();
  // Delivery dates from the window in admin Settings, worked out in the browser (today's date)
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the date is the browser's, after hydration
    setToday(new Date());
  }, []);
  const deliveryBy = today ? deliveryRange(today, settings?.shipping?.estimatedDeliveryDays) : null;
  // With Shiprocket set up, a PIN code check gives this shopper's own dates (they replace the window)
  const [pinCheck, setPinCheck] = useState<DeliveryCheck | null>(null);
  const pinDates = pinCheck?.source === 'shiprocket' && pinCheck.serviceable === true && pinCheck.estimate !== null;
  const { addItem: addToWishlist, removeItem: removeFromWishlist, isInWishlist } = useWishlistStore();

  const [product, setProduct] = useState<Product | null>(initialProduct ?? null);
  const [relatedProducts, setRelatedProducts] = useState<Product[]>(initialRelated ?? []);
  const [loading, setLoading] = useState(initialProduct === undefined);
  const [loadError, setLoadError] = useState<'not-found' | 'failed' | null>(initialProduct === null ? 'not-found' : null);
  const [quantity, setQuantity] = useState(1);
  const [viewMode, setViewMode] = useState<'images' | '3d'>('images');
  const [activeTab, setActiveTab] = useState<Tab>('description');
  const [isShareMenuOpen, setIsShareMenuOpen] = useState(false);

  useEffect(() => {
    let active = true;

    const loadRelated = async (productData: Product) => {
      // Related products: only when the product has a category (a missing one is not an error)
      const relatedCategory = categoryId(productData);
      if (!relatedCategory) return;
      try {
        const relatedResponse = await axiosInstance.get(
          `/products?category=${encodeURIComponent(relatedCategory)}&limit=${RELATED_LIMIT}`
        );
        const others = productPageFrom<Product>(relatedResponse.data).products.filter((p) => p._id !== productData._id);
        if (active) setRelatedProducts(others);
      } catch {
        if (active) setRelatedProducts([]);
      }
    };

    const loadProduct = async () => {
      try {
        setLoading(true);
        setLoadError(null);
        const response = await axiosInstance.get(`/products/${slug}`);
        const productData = productFrom<Product>(response.data) as Product;
        if (!active) return;
        setProduct(productData);
        // Show the product now; "You may also like" fills in when it arrives
        setLoading(false);
        await loadRelated(productData);
      } catch (error) {
        if (!active) return;
        setProduct(null);
        setLoadError(errorStatus(error) === 404 ? 'not-found' : 'failed');
      } finally {
        if (active) setLoading(false);
      }
    };

    /**
     * The server's copy can be a few minutes old (it is cached): read the product again, so the
     * stock and price the shopper acts on are the current ones. A failed read keeps what is shown.
     */
    const refreshProduct = async (shown: Product) => {
      try {
        const response = await axiosInstance.get(`/products/${slug}`);
        const fresh = productFrom<Product>(response.data);
        if (active && fresh) setProduct(fresh);
      } catch {
        // Keep the server's copy
      }
      if (initialRelated === undefined) await loadRelated(shown);
    };

    if (initialProduct === undefined) {
      loadProduct();
    } else if (initialProduct) {
      refreshProduct(initialProduct);
    }
    return () => {
      active = false;
    };
  }, [slug, initialProduct, initialRelated]);

  const handleAddToCart = () => {
    if (!product) return;
    announceAddToCart(product, addItem(product, quantity));
    setQuantity(1);
  };

  const inCart = cartItems.find((item) => item.product._id === product?._id)?.quantity ?? 0;
  const isSoldOut = !product || (product.stock ?? 0) <= 0;
  // What can still go in the bag: stock minus what is already there
  const maxQuantity = product ? remainingStock(product, inCart) : 0;

  const handleQuantityChange = (change: number) => {
    const newQuantity = quantity + change;
    if (newQuantity >= 1 && newQuantity <= maxQuantity) setQuantity(newQuantity);
  };

  const handleToggleWishlist = () => {
    if (!product) return;
    if (isInWishlist(product._id)) {
      removeFromWishlist(product._id);
      toast.success('Removed from wishlist', { description: product.name });
    } else {
      addToWishlist(product);
      toast.success('Added to wishlist', { description: product.name });
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-16 py-12 lg:px-8" aria-busy="true">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-2">
          <div className="sf-arch sf-skeleton mx-auto aspect-[4/5] w-full max-w-[560px]" />
          <div className="space-y-5 pt-6">
            <div className="sf-skeleton h-4 w-1/4" />
            <div className="sf-skeleton h-10 w-3/4" />
            <div className="sf-skeleton h-7 w-1/3" />
            <div className="sf-skeleton h-24" />
            <div className="sf-skeleton h-12" />
          </div>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-24 text-center">
        <div aria-hidden="true" className="sf-arch-frame mx-auto mb-8 h-36 w-24">
          <div className="sf-arch h-full bg-ivory-deep" />
        </div>
        <h1 className="sf-page-title">{loadError === 'failed' ? 'This product could not be loaded' : 'Product not found'}</h1>
        <p className="mt-4 text-ink-muted">
          {loadError === 'failed'
            ? 'Please check your connection and try again.'
            : 'This piece may have been removed, or the link is wrong.'}
        </p>
        <Link href="/shop" className="sf-btn sf-btn-jade mt-8">
          Browse the shop
        </Link>
      </div>
    );
  }

  const imageUrls =
    product.images && Array.isArray(product.images) && product.images.length > 0
      ? product.images.map((img: { url: string } | string) => (typeof img === 'string' ? img : img.url))
      : ['/placeholder-product.jpg'];

  // The selling price after any discount, and what is struck through beside it (lib/pricing)
  const { price: finalPrice, was, percentOff } = priceDisplayOf(product);
  const colourways = colourwaysOf(product, relatedProducts);
  const siblingIds = new Set(colourways.map((c) => c.product._id));
  const others = relatedProducts.filter((p) => !siblingIds.has(p._id));
  const related = (others.length > 0 ? others : relatedProducts).slice(0, 4);
  const category = product.category && typeof product.category === 'object' ? product.category : null;
  const wishlisted = isInWishlist(product._id);

  const share = (url: string) => {
    window.open(url, '_blank');
    setIsShareMenuOpen(false);
  };

  return (
    // On a phone the buy bar is fixed at the foot of the screen: the page ends clear of it
    <div className="pb-28 lg:pb-20">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-16 pt-3 sm:pt-6 lg:px-8">
        <ol className="flex flex-wrap items-center gap-1.5 font-label text-xs uppercase tracking-[0.16em] text-ink-muted">
          <li>
            <Link href="/" className="sf-hit hover:text-jade-800">
              Home
            </Link>
          </li>
          <ChevronRight className="h-3 w-3 text-gilt-500" {...ICON} />
          <li>
            <Link href="/shop" className="sf-hit hover:text-jade-800">
              Shop
            </Link>
          </li>
          {categoryName(product) && (
            <>
              <ChevronRight className="h-3 w-3 text-gilt-500" {...ICON} />
              <li>
                {category?.slug ? (
                  <Link href={`/shop?category=${category.slug}`} className="sf-hit hover:text-jade-800">
                    {categoryName(product)}
                  </Link>
                ) : (
                  <span>{categoryName(product)}</span>
                )}
              </li>
            </>
          )}
        </ol>
      </nav>

      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-16 pt-4 sm:pt-8 lg:px-8 lg:pt-10">
        <div className="relative grid grid-cols-1 gap-6 sm:gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-16">
          {/* Gallery */}
          <div className="space-y-4">
            {viewMode === 'images' ? (
              <ProductImageGallery images={imageUrls} productName={product.name} />
            ) : (
              <Suspense fallback={<div className="sf-skeleton aspect-[4/5]" />}>
                {product.model3D?.url && <Product3DViewer modelUrl={product.model3D.url} />}
              </Suspense>
            )}

            {product.model3D?.url && (
              <div className="flex justify-center gap-2" role="group" aria-label="View">
                {(['images', '3d'] as const).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => setViewMode(mode)}
                    aria-pressed={viewMode === mode}
                    className={`sf-btn sf-btn-sm ${viewMode === mode ? 'sf-btn-jade' : 'sf-btn-line'}`}
                  >
                    {mode === 'images' ? 'Photos' : '3D model'}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Details */}
          <div className="lg:sticky lg:top-8 lg:self-start">
            {/* On a phone the category is in the breadcrumb, and wishlist and share sit in the free
                corner beside the arch's curve: the name and price come up the screen */}
            <div className="flex items-start justify-between gap-4">
              {categoryName(product) ? <p className="sf-eyebrow hidden pt-1 sm:block">{categoryName(product)}</p> : <span className="hidden sm:block" />}
              <div className="absolute right-0 top-0 z-10 flex items-center gap-2 sm:static">
                <button
                  onClick={handleToggleWishlist}
                  aria-label={wishlisted ? 'Remove from Wishlist' : 'Add to Wishlist'}
                  aria-pressed={wishlisted}
                  className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors ${
                    wishlisted ? 'border-jade-800 bg-jade-800 text-gilt-300' : 'border-rule bg-paper text-jade-800 hover:border-jade-800'
                  }`}
                >
                  <Heart className={`h-[18px] w-[18px] ${wishlisted ? 'fill-current' : ''}`} {...ICON} />
                </button>
                <div className="relative">
                  <button
                    onClick={() => setIsShareMenuOpen(!isShareMenuOpen)}
                    aria-label="Share Product"
                    aria-expanded={isShareMenuOpen}
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-rule bg-paper text-jade-800 transition-colors hover:border-jade-800"
                  >
                    <Share2 className="h-[18px] w-[18px]" {...ICON} />
                  </button>
                  {isShareMenuOpen && (
                    <>
                      <div className="fixed inset-0 z-10" onClick={() => setIsShareMenuOpen(false)} aria-hidden="true" />
                      <m.div
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                        className="sf-panel absolute right-0 z-20 mt-2 w-60 py-1 shadow-[0_18px_40px_-24px_rgb(6_28_21/0.45)]"
                      >
                        {[
                          {
                            name: 'WhatsApp',
                            hint: 'Share via WhatsApp',
                            act: () =>
                              share(
                                `https://wa.me/?text=${encodeURIComponent(`Check out ${product.name} - ${inr(finalPrice)}`)}%20${encodeURIComponent(window.location.href)}`
                              ),
                          },
                          {
                            name: 'Facebook',
                            hint: 'Share on Facebook',
                            act: () => share(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(window.location.href)}`),
                          },
                          {
                            name: 'Twitter',
                            hint: 'Share on Twitter',
                            act: () =>
                              share(
                                `https://twitter.com/intent/tweet?url=${encodeURIComponent(window.location.href)}&text=${encodeURIComponent(`Check out ${product.name}`)}`
                              ),
                          },
                          {
                            name: 'Copy Link',
                            hint: 'Copy link to clipboard',
                            act: () => {
                              navigator.clipboard.writeText(window.location.href);
                              toast.success('Link copied');
                              setIsShareMenuOpen(false);
                            },
                          },
                        ].map((option) => (
                          <button
                            key={option.name}
                            type="button"
                            onClick={option.act}
                            className="block w-full px-4 py-2.5 text-left transition-colors hover:bg-ivory"
                          >
                            <span className="block text-sm text-jade-800">{option.name}</span>
                            <span className="block text-xs text-ink-muted">{option.hint}</span>
                          </button>
                        ))}
                      </m.div>
                    </>
                  )}
                </div>
              </div>
            </div>

            <h1 className="mt-2 font-display text-[clamp(1.75rem,1.4rem+1.6vw,2.75rem)] font-normal leading-[1.1] text-jade-800 sm:mt-3">
              {product.name}
            </h1>

            <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 sm:mt-5">
              <span className="sf-price text-[1.75rem]">{inr(finalPrice)}</span>
              {was !== null && (
                <>
                  <span className="text-lg text-ink-muted line-through">{inr(was)}</span>
                  <span className="bg-jade-800 px-2.5 py-1 font-label text-xs tracking-[0.16em] text-gilt-300">{percentOff}% OFF</span>
                </>
              )}
            </div>
            <p className="mt-1 text-sm text-ink-muted">Inclusive of GST</p>

            {product.description && (
              <p className="mt-5 max-w-[56ch] leading-relaxed text-ink sm:mt-6">
                {product.description.length > 200 ? `${product.description.substring(0, 200)}…` : product.description}
              </p>
            )}

            {/* Colourways: the same design in its other colours */}
            {colourways.length > 1 && (
              <div className="mt-8">
                <p className="sf-label">
                  Colourway: <span className="font-body normal-case tracking-normal text-ink">{colourways[0].label}</span>
                </p>
                <ul className="mt-3 flex flex-wrap gap-3">
                  {colourways.map(({ product: piece, label }) => {
                    const current = piece._id === product._id;
                    const photo = piece.images?.[0]?.url;
                    return (
                      <li key={piece._id}>
                        <Link
                          href={`/products/${piece.slug}`}
                          aria-current={current ? 'page' : undefined}
                          aria-label={`${label}${piece.stock <= 0 ? ', out of stock' : ''}`}
                          title={label}
                          className={`block h-14 w-14 rounded-full border p-[3px] transition-colors ${
                            current ? 'border-jade-800 ring-1 ring-gilt-500 ring-offset-2 ring-offset-ivory' : 'border-rule hover:border-gilt-500'
                          } ${piece.stock <= 0 ? 'opacity-50' : ''}`}
                        >
                          <span className="relative block h-full w-full overflow-hidden rounded-full bg-ivory-deep">
                            {photo && <Image src={photo} loader={loaderFor(photo)} alt="" fill sizes="56px" className="object-cover" />}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {isSoldOut && <p className="mt-8 font-label text-sm uppercase tracking-[0.18em] text-ruby">Sold out</p>}
            {!isSoldOut && maxQuantity === 0 && (
              <p className="mt-8 text-sm text-ink-muted">
                All {product.stock} available {product.stock === 1 ? 'piece is' : 'pieces are'} in your bag.
              </p>
            )}

            <div className="mt-8 flex flex-wrap items-end gap-3">
              {!isSoldOut && maxQuantity > 0 && (
                <div>
                  <span className="sf-label" id="quantity-label">
                    Quantity
                  </span>
                  <div className="flex h-12 items-center border border-rule bg-paper" role="group" aria-labelledby="quantity-label">
                    <button
                      onClick={() => handleQuantityChange(-1)}
                      disabled={quantity <= 1}
                      aria-label="Decrease quantity"
                      className="flex h-full w-11 items-center justify-center text-jade-800 transition-colors hover:bg-ivory disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <Minus className="h-3.5 w-3.5" {...ICON} />
                    </button>
                    <span className="w-10 text-center tabular-nums" aria-live="polite">
                      {quantity}
                    </span>
                    <button
                      onClick={() => handleQuantityChange(1)}
                      disabled={quantity >= maxQuantity}
                      aria-label="Increase quantity"
                      className="flex h-full w-11 items-center justify-center text-jade-800 transition-colors hover:bg-ivory disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <Plus className="h-3.5 w-3.5" {...ICON} />
                    </button>
                  </div>
                </div>
              )}
              {/* On a phone the button is in the buy bar at the foot of the screen (below) */}
              <button onClick={handleAddToCart} disabled={isSoldOut || maxQuantity === 0} className="sf-btn sf-btn-jade hidden h-12 min-w-[220px] flex-1 lg:inline-flex">
                <ShoppingBag className="h-4 w-4" {...ICON} />
                {isSoldOut ? 'Currently sold out' : 'Add to bag'}
              </button>
            </div>

            {/* Delivery and trust next to the button: most shoppers look for shipping before adding
                (Baymard), and read a date as the promise */}
            <ul className="mt-6 space-y-3 border-t border-rule pt-5 text-sm text-ink sm:mt-8 sm:pt-6" aria-label="Delivery and payment">
              {deliveryBy && !isSoldOut && !pinDates && (
                <li className="flex items-start gap-3" data-testid="delivery-estimate">
                  <Truck className="mt-0.5 h-[18px] w-[18px] shrink-0 text-gilt-700" {...ICON} />
                  <span>
                    Order today, usually delivered <span className="text-jade-800">{deliveryBy}</span>
                  </span>
                </li>
              )}
              {settings?.deliveryCheck === true && !isSoldOut && product && (
                <DeliveryCheckLine productId={product._id} quantity={quantity} onResult={setPinCheck} />
              )}
              <li className="flex items-center gap-3">
                {deliveryBy && !isSoldOut && !pinDates ? <span className="w-[18px] shrink-0" aria-hidden="true" /> : <Truck className="h-[18px] w-[18px] text-gilt-700" {...ICON} />}
                <span>{freeShippingLine(rules) ?? 'Shipping calculated at checkout'}</span>
              </li>
              <li className="flex items-center gap-3">
                <Award className="h-[18px] w-[18px] text-gilt-700" {...ICON} />
                <span>100% Authentic</span>
              </li>
              <li className="flex items-center gap-3">
                {!settingsLoading && codOffered ? (
                  <Banknote className="h-[18px] w-[18px] text-gilt-700" {...ICON} />
                ) : (
                  <Lock className="h-[18px] w-[18px] text-gilt-700" {...ICON} />
                )}
                <span>{!settingsLoading && codOffered ? 'Secure payment, or cash on delivery' : 'Secure payment'}</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Phones: the buy bar, fixed at the foot of the screen in place of the bottom navigation, so
            the price and Add to bag are always within the thumb's reach. Not full width (Baymard:
            a sticky button needs space around it). */}
        <div className="fixed inset-x-0 bottom-0 z-50 border-t border-gilt-500/60 bg-ivory/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-[6px] lg:hidden" data-testid="buy-bar">
          <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-3 px-4 sm:px-6">
            <div className="min-w-0 flex-1">
              <p className="flex items-baseline gap-2 leading-tight">
                <span className="sf-price text-lg">{inr(finalPrice)}</span>
                {was !== null && <span className="text-sm text-ink-muted line-through">{inr(was)}</span>}
              </p>
              <p className="truncate text-xs text-ink-muted">
                {isSoldOut ? 'This piece has sold out' : maxQuantity === 0 ? 'All available pieces are in your bag' : `incl. GST${quantity > 1 ? ` · ${quantity} pieces` : ''}`}
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddToCart}
              disabled={isSoldOut || maxQuantity === 0}
              className="sf-btn sf-btn-jade min-h-12 shrink-0 px-6"
            >
              <ShoppingBag className="h-4 w-4" {...ICON} />
              {isSoldOut ? 'Currently sold out' : 'Add to bag'}
            </button>
          </div>
        </div>

        {/* Details tabs */}
        <section className="mx-auto mt-20 max-w-4xl" aria-label="Product information">
          <div className="flex gap-6 overflow-x-auto border-b border-rule sm:justify-center sm:gap-10">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                aria-pressed={activeTab === tab.id}
                className={`-mb-px min-h-11 shrink-0 border-b-2 pb-3 pt-3 font-label text-xs uppercase tracking-[0.18em] transition-colors ${
                  activeTab === tab.id ? 'border-gilt-500 text-jade-800' : 'border-transparent text-ink-muted hover:text-jade-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <m.div
            key={activeTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            className="py-8"
          >
            {activeTab === 'description' && (
              <p className="sf-prose mx-auto whitespace-pre-line">{product.description || 'No description available.'}</p>
            )}
            {activeTab === 'specifications' &&
              (product.specifications && Array.isArray(product.specifications) && product.specifications.length > 0 ? (
                <dl className="mx-auto max-w-2xl">
                  {product.specifications.map((spec) => (
                    <div key={`${spec.label}-${spec.value}`} className="flex border-b border-rule py-3">
                      <dt className="w-1/3 font-label text-xs uppercase tracking-[0.16em] text-ink-muted">{spec.label}</dt>
                      <dd className="text-ink">{spec.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-center text-sm text-ink-muted">No specifications available.</p>
              ))}
            {activeTab === 'care' &&
              (product.precautions ? (
                <p className="sf-prose mx-auto whitespace-pre-line">{product.precautions}</p>
              ) : (
                <p className="text-center text-sm text-ink-muted">No care instructions available.</p>
              ))}
            {activeTab === 'reviews' && <ProductReviews productId={product._id} />}
          </m.div>
        </section>

        {related.length > 0 && (
          <section aria-labelledby="related-heading" className="mt-16">
            {/* Heading, ornament and grid are siblings in the section (no wrapper around the heading) */}
            <h2 id="related-heading" className="sf-title text-center">
              You may also like
            </h2>
            <Ornament className="mt-4" />
            <ul className="sf-grid-odd mt-10 grid grid-cols-2 gap-3 sm:gap-6 md:grid-cols-[repeat(auto-fit,minmax(200px,290px))] md:justify-center">
              {related.map((relatedProduct) => (
                <li key={relatedProduct._id}>
                  <ProductCard product={relatedProduct} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
