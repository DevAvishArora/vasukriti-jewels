'use client';

import { m } from 'framer-motion';
import { Heart, ShoppingCart, Trash2, ArrowRight } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AccountLayout } from '@/components/client/account/account-layout';
import { useWishlistStore } from '@/store/wishlist-store';
import { useCartStore } from '@/store/cart-store';
import { toast } from 'sonner';
import { priceDisplayOf } from '@/lib/pricing';
import { loaderFor } from '@/lib/image-loader';

export default function WishlistPage() {
  const router = useRouter();
  const { items, removeItem } = useWishlistStore();
  const { addItem: addToCart } = useCartStore();

  const handleRemoveFromWishlist = (productId: string, productName: string) => {
    removeItem(productId);
    toast.success('Removed from wishlist', {
      description: productName,
    });
  };

  const handleAddToCart = (product: typeof items[0]) => {
    addToCart(product, 1);
    removeItem(product._id);
    toast.success('Added to cart!', {
      description: `${product.name} moved from wishlist to cart`,
    });
  };

  const handleMoveAllToCart = () => {
    for (const product of items) {
      addToCart(product, 1);
    }
    for (const product of items) {
      removeItem(product._id);
    }
    toast.success('All items added to cart!', {
      description: `${items.length} items moved from wishlist`,
    });
  };

  return (
    <AccountLayout requireAuth={false}>
      <div className="space-y-6">
        {/* Header */}
        <div className="bg-paper border border-rule p-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display font-normal text-jade-800 text-2xl flex items-center gap-3">
                <Heart className="h-6 w-6" strokeWidth={1} style={{ color: 'var(--color-gilt-700)' }} />
                My Wishlist
              </h2>
              <p className="text-xs uppercase tracking-wider text-ink-muted mt-1">
                {items.length} {items.length === 1 ? 'item' : 'items'} saved for later
              </p>
            </div>
            {items.length > 0 && (
              <button
                onClick={handleMoveAllToCart}
                className="flex items-center gap-2 px-6 py-3 text-sm uppercase tracking-wider text-white hover:opacity-90 transition-opacity"
                style={{ backgroundColor: 'var(--color-jade-800)' }}
              >
                <ShoppingCart className="h-4 w-4" strokeWidth={1} />
                Add All to Cart
              </button>
            )}
          </div>
        </div>

        {/* Wishlist Items */}
        {items.length === 0 ? (
          <m.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-paper border border-rule p-12 text-center"
          >
            <Heart className="h-16 w-16 text-jade-300 mx-auto mb-4" strokeWidth={1} />
            <h3 className="font-display font-normal text-jade-800 text-xl mb-2">
              Your wishlist is empty
            </h3>
            <p className="text-sm text-ink-muted mb-6">
              Save your favorite items to buy them later!
            </p>
            <button
              onClick={() => router.push('/shop')}
              className="inline-flex items-center gap-2 px-6 py-3 text-sm uppercase tracking-wider text-white hover:opacity-90 transition-opacity"
              style={{ backgroundColor: 'var(--color-jade-800)' }}
            >
              Explore Products
              <ArrowRight className="h-4 w-4" strokeWidth={1} />
            </button>
          </m.div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {items.map((product, index) => (
              <m.div
                key={product._id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.05 }}
                className="bg-paper border border-rule hover:border-jade-800 transition-colors group"
              >
                {/* Product Image */}
                <div className="relative aspect-square bg-ivory">
                  <Link href={`/products/${product.slug}`}>
                    <Image
                      src={product.images?.[0]?.url || '/placeholder-product.jpg'}
                      loader={loaderFor(product.images?.[0]?.url)}
                      alt={product.name}
                      fill
                      sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 33vw"
                      className="object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </Link>

                  {/* Remove Button */}
                  <button
                    onClick={() => handleRemoveFromWishlist(product._id, product.name)}
                    className="absolute top-3 right-3 h-11 w-11 bg-paper border border-rule hover:border-ruby flex items-center justify-center transition-colors"
                    aria-label="Remove from wishlist"
                  >
                    <Trash2 className="h-4 w-4 text-ruby" strokeWidth={1} />
                  </button>

                  {/* Badges */}
                  <div className="absolute top-3 left-3 flex flex-col gap-2">
                    {priceDisplayOf(product).percentOff > 0 && (
                      <span className="px-2 py-1 text-xs uppercase tracking-wider text-gilt-300 bg-jade-800">
                        {priceDisplayOf(product).percentOff}% OFF
                      </span>
                    )}
                    {product.isFeatured && (
                      <span className="px-2 py-1 text-xs uppercase tracking-wider text-white bg-jade-800">
                        Featured
                      </span>
                    )}
                    {product.stock <= 0 && (
                      <span className="px-2 py-1 text-xs uppercase tracking-wider text-ink bg-ivory-deep">
                        Out of Stock
                      </span>
                    )}
                  </div>
                </div>

                {/* Product Info */}
                <div className="p-4">
                  <Link href={`/products/${product.slug}`} className="mb-2 flex min-h-11 items-center">
                    <h3 className="font-display font-normal text-jade-800 line-clamp-2 hover:opacity-60 transition-opacity">
                      {product.name}
                    </h3>
                  </Link>

                  {/* Category */}
                  <p className="text-xs uppercase tracking-wider text-ink-muted mb-3">
                    {typeof product.category === 'string'
                      ? product.category
                      : product.category?.name || 'Jewellery'}
                  </p>

                  {/* Price */}
                  <div className="flex items-baseline gap-2 mb-4">
                    <span className="text-lg text-ink">
                      ₹{priceDisplayOf(product).price.toLocaleString('en-IN')}
                    </span>
                    {/* A compare-at price of 0 used to print a stray "0" here */}
                    {priceDisplayOf(product).was !== null && (
                      <span className="text-sm text-ink-muted line-through">
                        ₹{(priceDisplayOf(product).was ?? 0).toLocaleString('en-IN')}
                      </span>
                    )}
                  </div>

                  {/* Stock Status */}
                  {product.stock > 0 && product.stock <= 10 && (
                    <p className="text-xs uppercase tracking-wider text-gilt-800 mb-3">
                      Only {product.stock} left in stock!
                    </p>
                  )}

                  {/* Action Buttons */}
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleAddToCart(product)}
                      disabled={product.stock <= 0}
                      className="flex-1 min-h-11 px-4 py-2 text-xs uppercase tracking-wider text-white hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                      style={{ backgroundColor: 'var(--color-jade-800)' }}
                    >
                      <ShoppingCart className="h-3 w-3" strokeWidth={1} />
                      Add to Cart
                    </button>
                    <Link
                      href={`/products/${product.slug}`}
                      className="px-4 py-2 border border-rule hover:border-jade-800 text-xs uppercase tracking-wider text-ink transition-colors flex items-center justify-center"
                    >
                      View
                    </Link>
                  </div>
                </div>
              </m.div>
            ))}
          </div>
        )}

        {/* Recommendations Section */}
        {items.length > 0 && (
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.3 }}
            className="bg-ivory border border-rule p-6 text-center"
          >
            <h3 className="font-display font-normal text-jade-800 text-lg mb-2">
              Looking for more?
            </h3>
            <p className="text-sm text-ink-muted mb-4">
              Discover our latest collection and trending designs
            </p>
            <Link
              href="/shop"
              className="inline-flex items-center gap-2 px-6 py-3 border border-jade-800 text-sm uppercase tracking-wider text-ink hover:bg-jade-800 hover:text-white transition-colors"
            >
              Browse All Products
              <ArrowRight className="h-4 w-4" strokeWidth={1} />
            </Link>
          </m.div>
        )}
      </div>
    </AccountLayout>
  );
}
