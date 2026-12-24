'use client';

import Link from 'next/link';
import Image from 'next/image';
import { loaderFor } from '@/lib/image-loader';
import { Heart } from 'lucide-react';
import { useCartStore } from '@/store/cart-store';
import { useWishlistStore } from '@/store/wishlist-store';
import { toast } from 'sonner';
import type { Product } from '@/types';
import { announceAddToCart } from '@/lib/cart-feedback';
import { priceDisplayOf } from '@/lib/pricing';

interface ProductCardProps {
  readonly product: Product;
  readonly index?: number;
  readonly showNewBadge?: boolean;
  /** Load the image first: for the cards a shopper sees without scrolling (the page's LCP). */
  readonly preload?: boolean;
  /** Image sizes for the grid the card sits in (defaults to 2, 3 and 4 across). */
  readonly sizes?: string;
}

const inr = (amount: number) => `₹${amount.toLocaleString('en-IN')}`;

/**
 * A product in a grid (Emerald Darbar): the photograph in a mehrab arch on a paper card, the
 * name in Playfair, the price (GST included), and "Add to bag" as a gold-underlined label.
 * The wishlist and bag buttons sit outside the product link, so no control is nested in another.
 */
export function ProductCard({ product, showNewBadge = false, preload = false, sizes }: ProductCardProps) {
  const { addItem } = useCartStore();
  const { addItem: addToWishlist, removeItem: removeFromWishlist, isInWishlist } = useWishlistStore();

  const isWishlisted = isInWishlist(product._id);
  const soldOut = (product.stock ?? 0) <= 0;

  const handleAddToCart = () => {
    announceAddToCart(product.name, addItem(product, 1));
  };

  const handleToggleWishlist = () => {
    if (isWishlisted) {
      removeFromWishlist(product._id);
      toast.success('Removed from wishlist', { description: product.name });
    } else {
      addToWishlist(product);
      toast.success('Added to wishlist', { description: product.name });
    }
  };

  // The selling price after any discount, and what is struck through beside it (lib/pricing)
  const { price: finalPrice, was, percentOff } = priceDisplayOf(product);

  return (
    // No entrance animation: a server-rendered card is visible from the first paint (an
    // opacity-0 start would hide the shop's largest image until the page's script has run)
    <article className="sf-card group relative flex h-full flex-col bg-paper border border-rule p-2.5 pb-4 text-center sm:p-3.5 sm:pb-5 [container-type:inline-size]">
      <Link href={`/products/${product.slug}`} className="block focus-visible:outline-offset-4">
        <div className="sf-card-media sf-arch relative aspect-[4/5] bg-ivory-deep">
          {product.images?.[0] ? (
            <Image
              src={product.images[0].url}
              loader={loaderFor(product.images[0].url)}
              alt={product.images[0].alt || product.name}
              fill
              className="object-cover"
              // Grids are 2 across on phones, 3 on tablets and 4 on wide screens
              sizes={sizes ?? '(max-width: 767px) 46vw, (max-width: 1279px) 31vw, 300px'}
              preload={preload}
            />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center font-display italic text-gilt-700">Vasukriti</span>
          )}
          {percentOff > 0 ? (
            <span className="absolute left-1/2 top-[14%] -translate-x-1/2 bg-jade-800 px-2.5 py-1 font-label text-xs tracking-[0.18em] text-gilt-300">
              {percentOff}% OFF
            </span>
          ) : (
            showNewBadge && (
              <span className="absolute left-1/2 top-[14%] -translate-x-1/2 bg-jade-800 px-2.5 py-1 font-label text-[0.625rem] tracking-[0.18em] text-gilt-300">
                NEW
              </span>
            )
          )}
        </div>
        <h3 className="mt-3.5 font-display text-[1.02rem] leading-snug text-ink line-clamp-2 sm:mt-4 sm:text-[1.1875rem]">{product.name}</h3>
        <p className="mt-1.5 flex flex-wrap items-baseline justify-center gap-x-2">
          <span className="sf-price text-[0.95rem] sm:text-base">{inr(finalPrice)}</span>
          {was !== null && <span className="text-sm text-ink-muted line-through">{inr(was)}</span>}
          <span className="text-xs text-ink-muted">incl. GST</span>
        </p>
      </Link>

      {/* Over the arch's lower right corner: 100cqw is the arch's width (the card's content box),
          so the top is the padding and border, plus the arch's height (5:4 of its width), less
          the button and its margin. Without container units it sits at the top right */}
      <button
        type="button"
        onClick={handleToggleWishlist}
        className="absolute right-[18px] top-[18px] z-10 flex h-9 w-9 items-center justify-center rounded-full bg-ivory text-jade-800 shadow-[0_6px_14px_-8px_rgb(6_28_21/0.6)] transition-transform hover:scale-105 supports-[top:1cqw]:top-[calc(100cqw_*_1.25_-_35px)] sm:right-[26px] sm:supports-[top:1cqw]:top-[calc(100cqw_*_1.25_-_33px)]"
        aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
        aria-pressed={isWishlisted}
      >
        <Heart className={`h-[18px] w-[18px] ${isWishlisted ? 'fill-jade-800' : ''}`} strokeWidth={1.4} aria-hidden="true" />
      </button>

      <div className="mt-auto pt-3">
        {soldOut ? (
          <span className="inline-block font-label text-[0.6875rem] uppercase tracking-[0.2em] text-ink-muted">Out of stock</span>
        ) : (
          <button type="button" onClick={handleAddToCart} className="sf-link">
            Add to bag<span className="sr-only">: {product.name}</span>
          </button>
        )}
      </div>
    </article>
  );
}
