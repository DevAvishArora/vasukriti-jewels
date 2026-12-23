'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { m, AnimatePresence, LazyMotion } from 'framer-motion';
import { Minus, Plus, Trash2, ShoppingBag, ArrowRight, Tag, Heart, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cartSubtotal, useCartStore } from '@/store/cart-store';
import { useAuthStore } from '@/store/auth-store';
import { useWishlistStore } from '@/store/wishlist-store';
import { useStoreSettings } from '@/hooks/use-store-settings';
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
  const [couponInput, setCouponInput] = useState('');
  const [checkedCoupon, setCheckedCoupon] = useState<AppliedCoupon | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [isCheckingCoupon, setIsCheckingCoupon] = useState(false);

  // Derived from the items on every render, so it follows every change
  const subtotal = cartSubtotal(items);
  // A coupon counts only while it is the stored code, the shopper is logged in and the cart is not empty
  const couponApplies = !!storedCouponCode && isAuthenticated && subtotal > 0;
  const appliedCoupon = couponApplies && checkedCoupon?.code === storedCouponCode ? checkedCoupon : null;
  const discount = appliedCoupon?.discountAmount ?? 0;
  // The same rules the server prices the order with (GET /settings/public)
  const { shippingCharge: shipping, tax, totalAmount: total } = priceOrder({ subtotal, discount }, rules);
  const shippingLine = freeShippingLine(rules);

  /** Asks the server whether the code applies to this subtotal (POST /coupons/validate). */
  const checkCoupon = async (code: string, amount: number): Promise<AppliedCoupon> => {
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
  }, [storedCouponCode, subtotal, couponApplies]);

  const handleQuantityChange = (productId: string, newQuantity: number) => {
    if (newQuantity >= 1) {
      updateQuantity(productId, newQuantity);
    }
  };

  const handleRemoveItem = (productId: string, productName: string) => {
    removeItem(productId);
    toast.success('Removed from cart', {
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
    if (!isAuthenticated) {
      setCouponError('Please log in to use a coupon');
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

  if (items.length === 0) {
    return (
      <>
        <div className="max-w-7xl mx-auto px-4 py-16">
          <m.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center"
          >
            <ShoppingBag className="h-20 w-20 text-gray-200 mx-auto mb-8" />
            <h1 className="text-3xl font-light text-gray-900 mb-4 tracking-wide">
              Your cart is empty
            </h1>
            <p className="text-gray-500 mb-8 max-w-md mx-auto font-light">
              Discover our curated collection of luxury jewelry
            </p>
            <div className="flex flex-col sm:flex-row gap-4 items-center justify-center">
              <Button
                asChild
                size="lg"
                className="h-12 px-8 text-white text-xs tracking-wider uppercase font-light"
                style={{ backgroundColor: '#7e1219' }}
              >
                <Link href="/shop">
                  Start Shopping
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
              <Button
                asChild
                variant="outline"
                size="lg"
                className="h-12 px-8 text-xs tracking-wider uppercase font-light"
              >
                <Link href="/account/wishlist">
                  <Heart className="mr-2 h-4 w-4" />
                  View Wishlist
                </Link>
              </Button>
            </div>
          </m.div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="max-w-7xl mx-auto px-4 py-8 md:py-12">
        {/* Header */}
        <m.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-12"
        >
          <h1 className="text-3xl md:text-4xl font-light text-gray-900 mb-2 tracking-wide">
            Shopping Cart
          </h1>
          <p className="text-gray-500 font-light">
            {items.length} {items.length === 1 ? 'item' : 'items'}
          </p>
        </m.div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Cart Items */}
          <div className="lg:col-span-2 space-y-4">
            {/* The items re-flow with a layout animation when one is removed: that needs domMax,
                loaded after the page and only here (the site's other animations use domAnimation) */}
            <LazyMotion features={loadDomMax}>
            <AnimatePresence mode="popLayout">
              {items.map((item, index) => (
                <m.div
                  key={item.product._id}
                  layout
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0, transition: { delay: index * 0.05 } }}
                  exit={{ opacity: 0, x: -100 }}
                  className="bg-white border border-gray-100 p-6 md:p-8 hover:border-gray-200 transition-colors"
                >
                  <div className="flex gap-4 md:gap-6">
                    {/* Product Image */}
                    <Link
                      href={`/products/${item.product.slug}`}
                      className="relative h-24 w-24 md:h-32 md:w-32 flex-shrink-0 overflow-hidden bg-gray-50"
                    >
                      <Image
                        src={
                          item.product.images?.[0]?.url ||
                          '/placeholder-product.jpg'
                        }
                        alt={item.product.name}
                        fill
                        className="object-cover hover:scale-105 transition-transform duration-300"
                      />
                    </Link>

                    {/* Product Details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start mb-3">
                        <div className="flex-1">
                          <Link
                            href={`/products/${item.product.slug}`}
                            className="text-base font-light text-gray-900 hover:text-gray-600 line-clamp-2 transition-colors"
                          >
                            {item.product.name}
                          </Link>
                          <p className="text-xs text-gray-500 mt-2 uppercase tracking-wider font-light">
                            SKU: {item.product.sku}
                          </p>
                        </div>

                        {/* Remove Button - Desktop */}
                        <button
                          onClick={() =>
                            handleRemoveItem(item.product._id, item.product.name)
                          }
                          className="hidden md:flex ml-4 text-gray-500 hover:text-red-500 transition-colors"
                          aria-label="Remove item"
                        >
                          <Trash2 className="h-5 w-5" />
                        </button>
                      </div>

                      {/* Price and Quantity */}
                      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mt-4">
                        {/* Quantity Controls */}
                        <div className="flex items-center gap-3">
                          <span className="text-xs font-light text-gray-500 uppercase tracking-wider">
                            Qty:
                          </span>
                          <div className="flex items-center border border-gray-200">
                            <button
                              onClick={() =>
                                handleQuantityChange(
                                  item.product._id,
                                  item.quantity - 1
                                )
                              }
                              disabled={item.quantity <= 1}
                              aria-label="Decrease quantity"
                              className="p-2 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                            >
                              <Minus className="h-4 w-4" />
                            </button>
                            <span className="px-4 font-light min-w-[3rem] text-center">
                              {item.quantity}
                            </span>
                            <button
                              onClick={() =>
                                handleQuantityChange(
                                  item.product._id,
                                  item.quantity + 1
                                )
                              }
                              disabled={item.quantity >= (item.product.stock || 0)}
                              aria-label="Increase quantity"
                              className="p-2 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                            >
                              <Plus className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        {/* Price */}
                        <div className="flex items-center justify-between md:justify-end gap-4">
                          <div className="text-right">
                            <p className="text-lg font-light text-gray-900">
                              ₹
                              {(item.price * item.quantity).toLocaleString(
                                'en-IN'
                              )}
                            </p>
                            {item.product.discount > 0 && (
                              <p className="text-sm text-gray-500 line-through font-light">
                                ₹
                                {(
                                  item.product.price * item.quantity
                                ).toLocaleString('en-IN')}
                              </p>
                            )}
                          </div>

                          {/* Remove Button - Mobile */}
                          <button
                            onClick={() =>
                              handleRemoveItem(
                                item.product._id,
                                item.product.name
                              )
                            }
                            className="md:hidden text-gray-500 hover:text-red-500 transition-colors"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-5 w-5" />
                          </button>
                        </div>
                      </div>

                      {/* Stock Warning */}
                      {(item.product.stock ?? 0) <= 0 ? (
                        <p className="text-sm text-[#7e1219] mt-2">Sold out: remove it to check out</p>
                      ) : (
                        item.quantity >= item.product.stock && (
                          <p className="text-xs text-gray-500 mt-2">
                            Only {item.product.stock} available
                          </p>
                        )
                      )}

                      {/* Move to Wishlist Button */}
                      <div className="mt-4 pt-4 border-t border-gray-100">
                        <button
                          onClick={() => handleMoveToWishlist(item)}
                          className="flex items-center gap-2 text-sm text-gray-600 hover:text-rose-600 transition-colors"
                        >
                          <Heart className="h-4 w-4" />
                          <span>Move to Wishlist</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </m.div>
              ))}
            </AnimatePresence>
            </LazyMotion>

            {/* Continue Shopping Button - Mobile */}
            <Button
              asChild
              variant="outline"
              className="w-full md:hidden mt-4"
            >
              <Link href="/shop">Continue Shopping</Link>
            </Button>
          </div>

          {/* Order Summary Sidebar */}
          <m.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.2 }}
            className="lg:col-span-1"
          >
            <div className="bg-gray-50 border border-gray-100 p-8 sticky top-24 space-y-8">
              <h2 className="text-xl font-light text-gray-900 tracking-wide">Order Summary</h2>

              {/* Coupon Code */}
              <div className="space-y-3">
                <p className="text-xs font-light text-gray-600 uppercase tracking-wider">
                  Coupon Code
                </p>
                <div className="flex gap-2">
                  <Input
                    type="text"
                    placeholder="Enter code"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleApplyCoupon();
                    }}
                    disabled={!!storedCouponCode || isCheckingCoupon}
                    aria-label="Coupon code"
                    className="flex-1"
                  />
                  <Button
                    onClick={handleApplyCoupon}
                    disabled={!!storedCouponCode || isCheckingCoupon}
                    variant="outline"
                  >
                    {isCheckingCoupon ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Apply'}
                  </Button>
                </div>
                {couponError && (
                  <p className="text-xs text-red-600" role="alert">
                    {couponError}
                    {!isAuthenticated && (
                      <>
                        {' '}
                        <Link href="/login?redirect=/cart" className="underline">
                          Log in
                        </Link>
                      </>
                    )}
                  </p>
                )}
                {storedCouponCode && (
                  <div className="flex items-center justify-between text-xs bg-gray-100 border border-gray-200 p-3">
                    <span className="text-gray-700 font-light flex items-center gap-2">
                      <Tag className="h-3 w-3" />
                      {storedCouponCode}
                      {!appliedCoupon && <span className="text-red-600">(not applied)</span>}
                    </span>
                    <button
                      onClick={handleRemoveCoupon}
                      className="text-gray-500 hover:text-gray-700 font-light"
                    >
                      Remove
                    </button>
                  </div>
                )}
                
            
              </div>

              {/* Price Breakdown */}
              <div className="space-y-4 border-t border-gray-200 pt-6">
                <div className="flex justify-between text-gray-600 font-light">
                  <span className="text-xs uppercase tracking-wider">Subtotal</span>
                  <span className="text-sm">{formatRupees(subtotal)}</span>
                </div>

                {discount > 0 && (
                  <div className="flex justify-between text-gray-600 font-light">
                    <span className="text-xs uppercase tracking-wider">Discount</span>
                    <span className="text-sm">-{formatRupees(discount)}</span>
                  </div>
                )}

                <div className="flex justify-between text-gray-600 font-light">
                  <span className="text-xs uppercase tracking-wider">Shipping</span>
                  <span className="text-sm">
                    {shipping === 0 ? (
                      <span className="text-gray-600 font-light">Free</span>
                    ) : (
                      formatRupees(shipping)
                    )}
                  </span>
                </div>

                {shipping > 0 && Number.isFinite(rules.freeShippingThreshold) && (
                  <p className="text-xs text-gray-500">
                    Add {formatRupees(rules.freeShippingThreshold - subtotal)} more for free shipping
                  </p>
                )}

                <div className="flex justify-between text-base font-light text-gray-900 border-t border-gray-200 pt-4">
                  <span className="uppercase tracking-wider">Total</span>
                  <span>{formatRupees(total)}</span>
                </div>
                <p className="text-xs text-gray-500">{gstIncludedLine(tax)}</p>
              </div>

              {/* Action Buttons */}
              <div className="space-y-3">
                <Button
                  onClick={() => router.push('/checkout')}
                  size="lg"
                  className="w-full h-12 text-white text-xs tracking-wider uppercase font-light"
                  style={{ backgroundColor: '#7e1219' }}
                >
                  Proceed to Checkout
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>

                <Button
                  asChild
                  variant="outline"
                  size="lg"
                  className="w-full h-12 hidden md:flex border-gray-200 text-xs tracking-wider uppercase font-light"
                >
                  <Link href="/shop">Continue Shopping</Link>
                </Button>
              </div>

              {/* Trust Badges */}
              <div className="border-t border-gray-200 pt-6 space-y-3 text-xs text-gray-500 font-light">
                <p className="flex items-center gap-2">
                  <span className="text-gray-500">✓</span>
                  Secure checkout
                </p>
                {shippingLine && (
                  <p className="flex items-center gap-2">
                    <span className="text-gray-500">✓</span>
                    {shippingLine}
                  </p>
                )}
              </div>
            </div>
          </m.div>
        </div>
      </div>
    </>
  );
}
