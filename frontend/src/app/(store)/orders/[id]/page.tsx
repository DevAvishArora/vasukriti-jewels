'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { m } from 'framer-motion';
import {
  CheckCircle,
  Package,
  MapPin,
  CreditCard,
  Calendar,
  FileText,
  ArrowRight,
  Loader2,
  ArrowLeft,
  Clock,
  Truck,
  XCircle,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import axiosInstance from '@/lib/axios-instance';
import type { Order } from '@/types';
import { useRequireAuth } from '@/hooks/use-require-auth';
import { formatPhone } from '@/lib/phone';
import { useCartStore } from '@/store/cart-store';
import { useBagUi } from '@/store/bag-ui-store';
import { productFrom } from '@/lib/storefront-payloads';
import { toast } from 'sonner';
import type { Product } from '@/types';
import { errorMessage, errorStatus } from '@/lib/api-error';
import { formatRupees, gstIncludedLine } from '@/lib/pricing';
import { useStoreSettings } from '@/hooks/use-store-settings';

const longDate = (date: Date | string) =>
  new Date(date).toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' });

/** The days after ordering the shop promises delivery in (admin Settings, default 3 to 7). */
function deliveryWindow(orderedAt: string, days?: { min?: number; max?: number }) {
  const min = typeof days?.min === 'number' ? days.min : 3;
  const max = typeof days?.max === 'number' ? Math.max(days.max, min) : Math.max(7, min);
  const at = (n: number) => {
    const date = new Date(orderedAt);
    date.setDate(date.getDate() + n);
    return date;
  };
  return min === max ? longDate(at(min)) : `${longDate(at(min))} to ${longDate(at(max))}`;
}

export default function OrderConfirmationPage() {
  const params = useParams();
  const router = useRouter();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { ready } = useRequireAuth();
  const { settings } = useStoreSettings();
  const addItem = useCartStore((state) => state.addItem);
  const [buyingAgain, setBuyingAgain] = useState(false);

  /** Puts the order's pieces back in the bag at today's price and stock, then opens the bag. */
  const buyAgain = async () => {
    if (!order) return;
    setBuyingAgain(true);
    try {
      const lines = order.items.map((item) => ({
        id: typeof item.product === 'string' ? item.product : item.product?._id,
        quantity: item.quantity,
        name: item.name,
      }));
      const current = await Promise.all(
        lines.map(async (line) => {
          if (!line.id) return null;
          try {
            const response = await axiosInstance.get(`/products/${line.id}`);
            return productFrom<Product>(response.data) ?? null;
          } catch {
            return null;
          }
        })
      );
      const missing: string[] = [];
      let added = 0;
      lines.forEach((line, index) => {
        const product = current[index];
        if (!product || product.isActive === false || (product.stock ?? 0) <= 0) {
          missing.push(line.name ?? 'A piece');
          return;
        }
        added += addItem(product, line.quantity).added;
      });
      if (added === 0) {
        toast.info(missing.length > 0 ? 'These pieces are not available right now' : 'Your bag already has every available piece');
        return;
      }
      if (missing.length > 0) toast.info(`Not available right now: ${missing.join(', ')}`);
      useBagUi.getState().setDrawerOpen(true);
    } finally {
      setBuyingAgain(false);
    }
  };

  useEffect(() => {
    const loadOrder = async () => {
      try {
        setLoading(true);
        setLoadError(null);
        const response = await axiosInstance.get(`/orders/${params.id}`);
        const orderData = response.data.data?.order || response.data.data;
        setOrder(orderData);
      } catch (error) {
        const status = errorStatus(error);
        setLoadError(
          status === 404 || status === 400
            ? 'We could not find this order.'
            : status === 403
              ? 'This order belongs to another account.'
              : errorMessage(error, 'This order could not be loaded. Please try again.')
        );
      } finally {
        setLoading(false);
      }
    };

    // Only once logged in: a guest is sent to the login page, which brings them back here
    if (params.id && ready) {
      loadOrder();
    }
  }, [params.id, ready]);

  const getStatusColor = (status: string) => {
    const colors = {
      pending: 'text-gilt-800 bg-gilt-100/60 border-gilt-500',
      confirmed: 'text-jade-700 bg-jade-200/30 border-jade-300',
      processing: 'text-jade-700 bg-jade-200/30 border-jade-300',
      shipped: 'text-jade-700 bg-jade-200/30 border-jade-300',
      delivered: 'text-jade-700 bg-jade-200/30 border-jade-300',
      cancelled: 'text-ruby bg-ruby/5 border-ruby/30',
    };
    return colors[status as keyof typeof colors] || colors.pending;
  };

  const getStatusIcon = (status: string) => {
    const icons = {
      pending: Clock,
      confirmed: CheckCircle,
      processing: Package,
      shipped: Truck,
      delivered: CheckCircle,
      cancelled: XCircle,
    };
    const Icon = icons[status as keyof typeof icons] || Clock;
    return <Icon className="h-5 w-5" strokeWidth={1.5} />;
  };

  if (loading) {
    return (
      <>
        <div className="max-w-3xl mx-auto px-4 py-16">
          <div className="flex flex-col items-center justify-center">
            <Loader2 className="h-12 w-12 text-jade-800 animate-spin mb-4" strokeWidth={1.5} />
            <p className="text-ink-muted">Loading order details...</p>
          </div>
        </div>
      </>
    );
  }

  if (!order) {
    return (
      <>
        <div className="max-w-3xl mx-auto px-4 py-24 text-center space-y-4">
          <h1 className="font-display font-normal text-jade-800 text-2xl">{loadError || 'Order not found'}</h1>
          <Link href="/account/orders" className="inline-block text-sm underline">
            Go to My Orders
          </Link>
        </div>
      </>
    );
  }

  const isCancelled = order.orderStatus === 'cancelled';
  const awaitingPayment = order.paymentMethod === 'razorpay' && order.paymentStatus === 'pending' && !isCancelled;

  const isDelivered = order.orderStatus === 'delivered';
  // A date the admin set wins; otherwise the window from Settings, counted from the order date
  const deliveryEstimate = order.estimatedDelivery
    ? longDate(order.estimatedDelivery)
    : deliveryWindow(order.createdAt, settings?.shipping?.estimatedDeliveryDays);

  return (
    <>
      <div className="max-w-5xl mx-auto px-4 py-12">
        {/* Back Button */}
        <button
          onClick={() => router.push('/account/orders')}
          className="flex min-h-11 items-center gap-2 text-ink-muted hover:text-jade-800 mb-8 transition-colors"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
          Back to Orders
        </button>

        {isCancelled && (
          <div className="bg-ruby/5 border border-ruby p-6 mb-8" role="status">
            <h1 className="font-display font-normal text-jade-800 text-2xl mb-1">Order cancelled</h1>
            <p className="text-ink-muted">
              {order.cancellationReason || 'This order was cancelled.'}
              {order.paymentMethod === 'razorpay' &&
                ' If you paid for it, the payment will be refunded.'}
            </p>
          </div>
        )}
        {awaitingPayment && (
          <div className="bg-gilt-100/60 border border-gilt-500 p-6 mb-8" role="status">
            <h1 className="font-display font-normal text-jade-800 text-2xl mb-1">Awaiting payment</h1>
            <p className="text-ink-muted">
              We have not received the payment for this order yet. If you just paid, it can take a few minutes to confirm.
            </p>
          </div>
        )}
        {/* Success Banner */}
        {!isCancelled && !awaitingPayment && (
        <m.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-jade-200/30 border border-jade-700 p-6 mb-8"
        >
          <div className="flex items-center gap-4">
            <div className="flex-shrink-0">
              <CheckCircle className="h-12 w-12 text-jade-700" strokeWidth={1.5} />
            </div>
            <div className="flex-1">
              <h1 className="font-display font-normal text-jade-800 text-2xl mb-1">
                Order Placed Successfully!
              </h1>
              <p className="text-ink-muted">
                Thank you for your purchase. Your order has been confirmed.
              </p>
            </div>
          </div>
        </m.div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Content */}
          <div className="lg:col-span-2 space-y-6">
            {/* Order Details Card */}
            <m.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="bg-paper border border-rule p-6"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pb-6 border-b border-rule">
                <div>
                  <h2 className="font-display font-normal text-jade-800 text-xs mb-2">
                    Order Number
                  </h2>
                  <p className="text-xl text-ink">
                    #{order.orderNumber}
                  </p>
                </div>

                <div>
                  <h2 className="font-display font-normal text-jade-800 text-xs mb-2">
                    Order Date
                  </h2>
                  <p className="text-lg text-ink">
                    {new Date(order.createdAt).toLocaleDateString('en-IN', {
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                    })}
                  </p>
                </div>

                {isDelivered ? (
                  <div>
                    <h2 className="font-display font-normal text-jade-800 text-xs mb-2 flex items-center gap-1">
                      <Calendar className="h-4 w-4" strokeWidth={1.5} />
                      Delivered
                    </h2>
                    <p className="text-lg text-jade-800" data-testid="order-delivery">
                      {order.deliveredAt ? longDate(order.deliveredAt) : 'Delivered'}
                    </p>
                  </div>
                ) : (
                  !isCancelled && (
                    <div>
                      <h2 className="font-display font-normal text-jade-800 text-xs mb-2 flex items-center gap-1">
                        <Calendar className="h-4 w-4" strokeWidth={1.5} />
                        Estimated Delivery
                      </h2>
                      <p className="text-lg text-jade-800" data-testid="order-delivery">
                        {deliveryEstimate}
                      </p>
                    </div>
                  )
                )}

                <div>
                  <h2 className="font-display font-normal text-jade-800 text-xs mb-2">
                    Total Amount
                  </h2>
                  <p className="text-2xl text-ink">
                    ₹{order.totalAmount.toLocaleString('en-IN')}
                  </p>
                </div>
              </div>

              {/* Order Status */}
              <div className="mt-6">
                <h2 className="font-display font-normal text-jade-800 text-xs mb-3">
                  Order Status
                </h2>
                <div className={`flex items-center gap-3 p-4 border ${getStatusColor(order.orderStatus)}`}>
                  {getStatusIcon(order.orderStatus)}
                  <div>
                    <p className="text-ink capitalize uppercase tracking-wider text-sm">
                      {order.orderStatus.replace('-', ' ')}
                    </p>
                    <p className="text-sm text-ink-muted">
                      Your order is being processed
                    </p>
                  </div>
                </div>
              </div>
            </m.div>

            {/* Order Items */}
            <m.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
              className="bg-paper border border-rule p-6"
            >
              <h2 className="font-display font-normal text-jade-800 text-lg mb-4 flex items-center gap-2">
                <Package className="h-5 w-5 text-jade-800" strokeWidth={1.5} />
                Order Items ({order.items.length})
              </h2>
              <div className="space-y-4">
                {order.items.map((item) => (
                  <div
                    key={typeof item.product === 'string' ? item.product : item.product._id}
                    className="flex gap-4 pb-4 border-b border-rule last:border-0"
                  >
                    <div className="relative h-20 w-20 flex-shrink-0 bg-ivory">
                      <Image
                        src={item.image || '/placeholder-product.jpg'}
                        alt={item.name}
                        fill
                        className="object-cover"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-display font-normal text-jade-800">{item.name}</h3>
                      <p className="text-sm text-ink-muted">Qty: {item.quantity}</p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-ink">
                        ₹{item.subtotal.toLocaleString('en-IN')}
                      </p>
                      <p className="text-sm text-ink-muted">
                        ₹{item.price.toLocaleString('en-IN')} each
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </m.div>

            {/* Shipping Address */}
            <m.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }}
              className="bg-paper border border-rule p-6"
            >
              <h2 className="font-display font-normal text-jade-800 text-lg mb-4 flex items-center gap-2">
                <MapPin className="h-5 w-5 text-jade-800" strokeWidth={1.5} />
                Delivery Address
              </h2>
              <div className="text-ink space-y-1">
                <p className="font-normal text-ink">{order.shippingAddress.fullName}</p>
                <p>{formatPhone(order.shippingAddress.phone)}</p>
                <p>{order.shippingAddress.addressLine1}</p>
                {order.shippingAddress.addressLine2 && (
                  <p>{order.shippingAddress.addressLine2}</p>
                )}
                <p>
                  {order.shippingAddress.city}, {order.shippingAddress.state} -{' '}
                  {order.shippingAddress.pincode}
                </p>
              </div>
            </m.div>

            {/* Payment Method */}
            <m.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4 }}
              className="bg-paper border border-rule p-6"
            >
              <h2 className="font-display font-normal text-jade-800 text-lg mb-4 flex items-center gap-2">
                <CreditCard className="h-5 w-5 text-jade-800" strokeWidth={1.5} />
                Payment Method
              </h2>
              <div className="flex items-center justify-between">
                <div className="">
                  <p className="text-ink">
                    {order.paymentMethod === 'cod'
                      ? 'Cash on Delivery'
                      : 'Online Payment'}
                  </p>
                  <p className="text-sm text-ink-muted capitalize">
                    Status: {order.paymentStatus}
                  </p>
                </div>
                {order.paymentMethod === 'cod' && (
                  <div className="px-3 py-1 bg-jade-200/30 text-jade-700 text-sm border border-jade-300 uppercase tracking-wider">
                    Pay on delivery
                  </div>
                )}
              </div>
            </m.div>
          </div>

          {/* Order Summary Sidebar */}
          <div className="lg:col-span-1">
            <m.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.5 }}
              className="bg-paper border border-rule p-6 sticky top-24"
            >
              <h2 className="font-display font-normal text-jade-800 text-lg mb-4">
                Order Summary
              </h2>

              {/* Price Summary */}
              <div className="space-y-3 mb-6">
                <div className="flex justify-between text-ink">
                  <span>Subtotal</span>
                  <span>₹{order.subtotal.toLocaleString('en-IN')}</span>
                </div>

                {order.discount > 0 && (
                  <div className="flex justify-between text-jade-700">
                    <span>Discount {order.couponCode && `(${order.couponCode})`}</span>
                    <span>-₹{order.discount.toLocaleString('en-IN')}</span>
                  </div>
                )}

                <div className="flex justify-between text-ink">
                  <span>Shipping</span>
                  <span>
                    {order.shippingCharge === 0 ? (
                      <span className="text-jade-700">Free</span>
                    ) : (
                      `₹${order.shippingCharge.toLocaleString('en-IN')}`
                    )}
                  </span>
                </div>

                <div className="flex justify-between text-ink border-t border-rule pt-3">
                  <span className="font-normal">Total</span>
                  <span className="font-normal text-lg" data-testid="order-total">{formatRupees(order.totalAmount)}</span>
                </div>
                <p className="text-xs text-ink-muted" data-testid="order-gst">
                  {gstIncludedLine(order.tax)}
                </p>
              </div>

              {/* Action Buttons */}
              <div className="space-y-3 pt-4 border-t border-rule">
                {/* Buying a favourite again is one tap: the pieces go back in the bag at today's price */}
                <button type="button" onClick={buyAgain} disabled={buyingAgain} className="sf-btn sf-btn-jade w-full">
                  {buyingAgain ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Package className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />}
                  Buy again
                </button>
                <button type="button" onClick={() => router.push(`/account/orders`)} className="sf-btn sf-btn-line w-full">
                  <FileText className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
                  View All Orders
                </button>
                <Link href="/shop" className="sf-link mx-auto flex w-fit items-center gap-2">
                  Continue Shopping
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.4} aria-hidden="true" />
                </Link>
              </div>
            </m.div>
          </div>
        </div>

        {/* Help Text */}
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.6 }}
          className="mt-8 text-center text-sm text-ink-muted"
        >
          <p>
            Need help with your order?{' '}
            <Link
              href="/contact"
              className="text-jade-800 hover:text-[#6a0f15] font-normal"
            >
              Contact Support
            </Link>
          </p>
        </m.div>
      </div>
    </>
  );
}
