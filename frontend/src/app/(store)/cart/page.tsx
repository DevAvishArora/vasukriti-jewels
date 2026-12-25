'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { m, AnimatePresence, LazyMotion } from 'framer-motion';
import { Minus, Plus, Trash2, ShoppingBag, ArrowRight, Tag, Heart, Loader2, Lock, Truck } from 'lucide-react';
import { loaderFor } from '@/lib/image-loader';
import { cartCount, cartSubtotal, useCartStore } from '@/store/cart-store';
import { useAuthStore } from '@/store/auth-store';
import { useWishlistStore } from '@/store/wishlist-store';
import { useStoreSettings } from '@/hooks/use-store-settings';
import { useFreshCart } from '@/hooks/use-fresh-cart';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { formatRupees, freeShippingLine, gstIncludedLine, priceOrder } from '@/lib/pricing';
import { toast } from 'sonner';

const loadDomMax = () => import('@/lib/motion-max').then((mod) => mod.default);

interface AppliedCoupon {
  code: string;
  discountAmount: number;
}

export default function CartPage() {
  const router = useRouter();
  const items = useCartStore((state) => state.items);
  const updateQuantity = useCartStore((state) => state.updateQuantity);
  const removeItem = useCartStore((state) => state.removeItem);
  const storedCouponCode = useCartStore((state) => state.couponCode);
  const setStoredCouponCode = useCartStore((state) => state.setCouponCode);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const { addItem: addToWishlist, isInWishlist } = useWishlistStore();
  const { rules } = useStoreSettings();
  // The prices and stock as they are now, not as they were when each piece was added
  useFreshCart();
  const [couponInput, setCouponInput] = useState('');
  const [checkedCoupon, setCheckedCoupon] = useState<AppliedCoupon | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [isCheckingCoupon, setIsCheckingCoupon] = useState(false);

  // Derived from the items on every render, so it follows every change
  const subtotal = cartSubtotal(items);
  const pieceCount = cartCount(items);
  // A sold-out piece, or more than the stock, cannot be ordered: say so before the checkout does
  const soldOut = items.find((item) => (item.product.stock ?? 0) <= 0);
  const overStock = items.find((item) => item.quantity > (item.product.stock ?? 0));
  const blocked = soldOut
    ? `${soldOut.product.name} has sold out: remove it to check out.`
    : overStock
      ? `Only ${overStock.product.stock} of ${overStock.product.name} left: lower the quantity to check out.`
      : null;
  // A coupon counts only while it is the stored code and the cart is not empty (a guest may use one:
  // its once-per-customer limit is checked again for the guest's email and phone at checkout)
  const couponApplies = !!storedCouponCode && subtotal > 0;
  const appliedCoupon = couponApplies && checkedCoupon?.code === storedCouponCode ? checkedCoupon : null;
  const discount = appliedCoupon?.discountAmount ?? 0;
  // The same rules the server prices the order with (GET /settings/public)
  const { shippingCharge: shipping, tax, totalAmount: total } = priceOrder({ subtotal, discount }, rules);
  const shippingLine = freeShippingLine(rules);

  /**
   * Asks the server whether the code applies to this subtotal: POST /coupons/validate when signed
   * in, the guest quote (POST /guest/orders/quote, the bag priced with the code) otherwise.
   */
  const checkCoupon = async (code: string, amount: number): Promise<AppliedCoupon> => {
    if (!isAuthenticated) {
      const lines = items.map((item) => ({ product: item.product._id, quantity: item.quantity }));
      const response = await axiosInstance.post('/guest/orders/quote', { items: lines, couponCode: code });
      const quote = response.data.data;
      return { code: quote.couponCode ?? code, discountAmount: Number(quote.discount) || 0 };
    }
    const response = await axiosInstance.post('/coupons/validate', { code, orderAmount: amount });
    const data = response.data.data;
    return { code: data.code, discountAmount: Number(data.discountAmount) || 0 };
  };

  // A coupon depends on the subtotal (minimum order, percentage): check it again when the cart changes
  useEffect(() => {
    if (!couponApplies || !storedCouponCode) return;
    let active = true;
    checkCoupon(storedCouponCode, subtotal)
      .then((coupon) => {
        if (!active) return;
        setCheckedCoupon(coupon);
        setCouponError(null);
      })
      .catch((error) => {
        if (!active) return;
        setCheckedCoupon(null);
        setCouponError(errorMessage(error, 'This coupon cannot be used'));
      });
    return () => {
      active = false;
    };
    // checkCoupon reads the bag's lines, which the subtotal follows
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedCouponCode, subtotal, couponApplies, isAuthenticated]);

  const handleQuantityChange = (productId: string, newQuantity: number) => {
    if (newQuantity >= 1) {
      updateQuantity(productId, newQuantity);
    }
  };

  const handleRemoveItem = (productId: string, productName: string) => {
    removeItem(productId);
    toast.success('Removed from bag', {
      description: productName,
    });
  };

  const handleMoveToWishlist = (item: typeof items[0]) => {
    if (isInWishlist(item.product._id)) {
      toast.info('Already in wishlist');
      return;
    }
    
    addToWishlist(item.product);
    removeItem(item.product._id);
    toast.success('Moved to wishlist', {
      description: item.product.name,
      action: {
        label: 'View',
        onClick: () => router.push('/account/wishlist'),
      },
    });
  };

  const handleApplyCoupon = async () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) {
      setCouponError('Please enter a coupon code');
      return;
    }
    setIsCheckingCoupon(true);
    setCouponError(null);
    try {
      const coupon = await checkCoupon(code, subtotal);
      setCheckedCoupon(coupon);
      setStoredCouponCode(coupon.code);
      setCouponInput('');
      toast.success('Coupon applied', { description: `You save ${formatRupees(coupon.discountAmount)}` });
    } catch (error) {
      setCouponError(errorMessage(error, 'This coupon cannot be used'));
    } finally {
      setIsCheckingCoupon(false);
    }
  };

  const handleRemoveCoupon = () => {
    setCheckedCoupon(null);
    setStoredCouponCode(null);
    setCouponError(null);
  };

  const stepper =
    'flex h-11 w-11 items-center justify-center text-jade-800 transition-colors hover:bg-ivory disabled:cursor-not-allowed disabled:opacity-30';
  const row = 'flex justify-between items-baseline';

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-20 text-center lg:py-28">
        <div aria-hidden="true" className="sf-arch-frame mx-auto mb-10 h-48 w-36">
          <div className="sf-arch flex h-full items-end justify-center bg-ivory-deep pb-8">
            <ShoppingBag className="h-9 w-9 text-gilt-700" strokeWidth={1.2} />
          </div>
        </div>
        <h1 className="sf-page-title">Your bag is empty</h1>
        <div className="sf-ornament my-6" aria-hidden="true">
          <i />
        </div>
        <p className="mx-auto max-w-md text-ink-muted">Handcrafted colour, chosen piece by piece. Find something you love.</p>
        <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link href="/shop" className="sf-btn sf-btn-jade">
            Start Shopping
            <ArrowRight className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
          </Link>
          <Link href="/account/wishlist" className="sf-btn sf-btn-line">
            <Heart className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
            View Wishlist
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-28 pt-6 sm:px-6 sm:pt-10 lg:px-16 lg:pb-20 lg:pt-14">
      <header className="mb-6 text-center sm:mb-10 lg:mb-14">
        <h1 className="sf-page-title">Your bag</h1>
        <div className="sf-ornament mt-3 sm:mt-5" aria-hidden="true">
          <i />
        </div>
        {/* Pieces, as the header's bag count and the drawer say */}
        <p className="mt-3 text-ink-muted sm:mt-4">
          {pieceCount} {pieceCount === 1 ? 'piece' : 'pieces'}
        </p>
      </header>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-14">
        <div>
          <ul className="border-t border-rule">
            {/* The items re-flow with a layout animation when one is removed: that needs domMax,
                loaded after the page and only here (the site's other animations use domAnimation) */}
            <LazyMotion features={loadDomMax}>
              <AnimatePresence mode="popLayout">
                {items.map((item, index) => (
                  <m.li
                    key={item.product._id}
                    layout
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0, transition: { delay: index * 0.04, duration: 0.4, ease: [0.16, 1, 0.3, 1] } }}
                    exit={{ opacity: 0, x: -80 }}
                    className="flex gap-4 border-b border-rule py-6 sm:gap-7"
                  >
                    <Link
                      href={`/products/${item.product.slug}`}
                      className="sf-card relative h-[130px] w-[104px] shrink-0 sm:h-[170px] sm:w-[136px]"
                      tabIndex={-1}
                      aria-hidden="true"
                    >
                      <span className="sf-arch-frame block h-full">
                        <span className="sf-arch sf-card-media relative block h-full bg-ivory-deep">
                          <Image
                            src={item.product.images?.[0]?.url || '/placeholder-product.jpg'}
                            loader={loaderFor(item.product.images?.[0]?.url)}
                            alt=""
                            fill
                            sizes="136px"
                            className="object-cover"
                          />
                        </span>
                      </span>
                    </Link>

                    <div className="flex min-w-0 flex-1 flex-col">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <Link
                            href={`/products/${item.product.slug}`}
                            className="line-clamp-2 font-display text-lg leading-snug text-jade-800 hover:text-gilt-700 sm:text-xl"
                          >
                            {item.product.name}
                          </Link>
                          <p className="mt-1 hidden text-xs uppercase tracking-[0.14em] text-ink-muted sm:block">SKU: {item.product.sku}</p>
                        </div>
                        <div className="text-right">
                          <p className="sf-price sm:text-lg">₹{(item.price * item.quantity).toLocaleString('en-IN')}</p>
                          {item.product.discount > 0 && (
                            <p className="text-sm text-ink-muted line-through">₹{(item.product.price * item.quantity).toLocaleString('en-IN')}</p>
                          )}
                        </div>
                      </div>

                      {(item.product.stock ?? 0) <= 0 ? (
                        <p className="mt-2 text-sm text-ruby">Sold out: remove it to check out</p>
                      ) : (
                        item.quantity >= item.product.stock && <p className="mt-2 text-xs text-ink-muted">Only {item.product.stock} available</p>
                      )}

                      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-4">
                        <div className="flex items-center border border-rule bg-paper" role="group" aria-label={`Quantity of ${item.product.name}`}>
                          <button
                            onClick={() => handleQuantityChange(item.product._id, item.quantity - 1)}
                            disabled={item.quantity <= 1}
                            aria-label="Decrease quantity"
                            className={stepper}
                          >
                            <Minus className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                          </button>
                          <span className="min-w-[2.5rem] text-center tabular-nums">{item.quantity}</span>
                          <button
                            onClick={() => handleQuantityChange(item.product._id, item.quantity + 1)}
                            disabled={item.quantity >= (item.product.stock || 0)}
                            aria-label="Increase quantity"
                            className={stepper}
                          >
                            <Plus className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                          </button>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => handleMoveToWishlist(item)}
                            className="flex h-11 items-center gap-2 px-2 text-sm text-ink-muted transition-colors hover:text-jade-800"
                          >
                            <Heart className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
                            <span>Move to Wishlist</span>
                          </button>
                          <button
                            onClick={() => handleRemoveItem(item.product._id, item.product.name)}
                            className="flex h-11 w-11 shrink-0 items-center justify-center text-ink-muted transition-colors hover:text-ruby"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-[18px] w-[18px]" strokeWidth={1.4} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </m.li>
                ))}
              </AnimatePresence>
            </LazyMotion>
          </ul>
          <Link href="/shop" className="sf-link mt-6">
            Continue Shopping
          </Link>
        </div>

        <aside aria-labelledby="summary-heading">
          <div className="sf-panel space-y-7 p-6 sm:p-8 lg:sticky lg:top-8">
            <h2 id="summary-heading" className="font-display text-2xl text-jade-800">
              Order Summary
            </h2>

            <div className="space-y-3">
              <label htmlFor="coupon-code" className="sf-label">
                Coupon Code
              </label>
              <div className="flex gap-2">
                <input
                  id="coupon-code"
                  type="text"
                  placeholder="Enter code"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleApplyCoupon();
                  }}
                  disabled={!!storedCouponCode || isCheckingCoupon}
                  aria-label="Coupon code"
                  className="sf-field flex-1 uppercase placeholder:normal-case"
                />
                <button onClick={handleApplyCoupon} disabled={!!storedCouponCode || isCheckingCoupon} className="sf-btn sf-btn-line px-5">
                  {isCheckingCoupon ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Checking" /> : 'Apply'}
                </button>
              </div>
              {couponError && (
                <p className="text-sm text-ruby" role="alert">
                  {couponError}
                </p>
              )}
              {storedCouponCode && (
                <div className="flex items-center justify-between border border-gilt-500 bg-ivory px-3 py-2 text-sm">
                  <span className="flex items-center gap-2 text-jade-800">
                    <Tag className="h-3.5 w-3.5 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
                    {storedCouponCode}
                    {!appliedCoupon && <span className="text-ruby">(not applied)</span>}
                  </span>
                  <button onClick={handleRemoveCoupon} className="sf-link">
                    Remove
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-3 border-t border-rule pt-6 text-[0.95rem]">
              <div className={row}>
                <span className="text-ink-muted">Subtotal</span>
                <span className="tabular-nums">{formatRupees(subtotal)}</span>
              </div>
              {discount > 0 && (
                <div className={row}>
                  <span className="text-ink-muted">Discount</span>
                  <span className="tabular-nums text-jade-800">-{formatRupees(discount)}</span>
                </div>
              )}
              <div className={row}>
                <span className="text-ink-muted">Shipping</span>
                <span className="tabular-nums">{shipping === 0 ? 'Free' : formatRupees(shipping)}</span>
              </div>
              {shipping > 0 && Number.isFinite(rules.freeShippingThreshold) && (
                <p className="text-sm text-gilt-700">Add {formatRupees(rules.freeShippingThreshold - subtotal)} more for free shipping</p>
              )}
              <div className={`${row} border-t border-rule pt-4`}>
                <span className="font-display text-xl text-jade-800">Total</span>
                <span className="sf-price text-xl">{formatRupees(total)}</span>
              </div>
              <p className="text-xs text-ink-muted">{gstIncludedLine(tax)}</p>
            </div>

            {blocked && (
              <p role="alert" className="text-sm text-ruby">
                {blocked}
              </p>
            )}
            {/* On a phone the checkout button is in the bar at the foot of the screen (below) */}
            <button onClick={() => router.push('/checkout')} disabled={!!blocked} className="sf-btn sf-btn-jade hidden w-full lg:inline-flex">
              Proceed to Checkout
              <ArrowRight className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
            </button>

            <ul className="space-y-2.5 border-t border-rule pt-6 text-sm text-ink-muted">
              <li className="flex items-center gap-2.5">
                <Lock className="h-4 w-4 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
                Secure checkout
              </li>
              {shippingLine && (
                <li className="flex items-center gap-2.5">
                  <Truck className="h-4 w-4 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
                  {shippingLine}
                </li>
              )}
            </ul>
          </div>
        </aside>
      </div>

      {/* Phones: the total and checkout, fixed at the foot of the screen in place of the bottom
          navigation, so the next step never needs a scroll past the summary */}
      <div className="fixed inset-x-0 bottom-0 z-50 border-t border-gilt-500/60 bg-ivory/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-[6px] lg:hidden" data-testid="checkout-bar">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-3 px-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <p className="flex items-baseline gap-2 leading-tight">
              <span className="font-label text-xs uppercase tracking-[0.16em] text-ink-muted">Total</span>
              <span className="sf-price text-lg">{formatRupees(total)}</span>
            </p>
            <p className="truncate text-xs text-ink-muted">{blocked ? 'See the note in your bag to check out' : shipping === 0 ? 'Free shipping · GST included' : 'Shipping and GST included'}</p>
          </div>
          <button
            type="button"
            onClick={() => router.push('/checkout')}
            disabled={!!blocked}
            aria-label="Proceed to Checkout"
            className="sf-btn sf-btn-jade min-h-12 shrink-0 px-6"
          >
            Checkout
            <ArrowRight className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
