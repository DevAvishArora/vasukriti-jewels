'use client';

import { Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, Package, Home, FileText, Truck, Lock } from 'lucide-react';
import { useStoreSettings } from '@/hooks/use-store-settings';
import { freeShippingLine } from '@/lib/pricing';
import { deliveryRange } from '@/lib/delivery';
import { parseGuestLink, recallGuestOrder, subscribeToHash } from '@/lib/guest-order';
import { GuestAccountOffer, GuestLinkBox } from '@/components/client/checkout/guest-order-panels';

const noSubscription = () => () => {};
const readHash = () => globalThis.window.location.hash;

function ThankYouContent() {
  const searchParams = useSearchParams();
  const { rules, settings } = useStoreSettings();
  // The expected arrival, from the window in admin Settings (Baymard: confirm with a date)
  const [placedAt, setPlacedAt] = useState<Date | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the browser's clock, after hydration
    setPlacedAt(new Date());
  }, []);
  const deliveryBy = placedAt ? deliveryRange(placedAt, settings?.shipping?.estimatedDeliveryDays) : null;
  const orderId = searchParams.get('orderId') ?? '';
  const orderNumber = searchParams.get('orderNumber') ?? '';
  const paymentPending = searchParams.get('payment') === 'pending';
  // A guest order: its private link is after '#' (never sent to a server), or kept for this tab
  const isGuestOrder = searchParams.get('guest') === '1';
  const hash = useSyncExternalStore(subscribeToHash, readHash, () => '');
  const remembered = useSyncExternalStore(
    noSubscription,
    () => globalThis.window.sessionStorage.getItem('vk-guest-order') ?? '',
    () => ''
  );
  const fromHash = parseGuestLink(hash);
  const rememberedOrder = remembered ? recallGuestOrder(orderId) : null;
  const guestAccess = isGuestOrder ? (fromHash?.orderId === orderId ? fromHash : rememberedOrder) : null;
  const shippingLine = freeShippingLine(rules);

  // Reached without an order (a bookmark, a typed URL): do not claim an order was placed
  if (!orderId) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-24 text-center">
        <h1 className="sf-page-title">No order to show</h1>
        <p className="mt-4 text-ink-muted">Your orders are listed in your account.</p>
        <div className="mt-8 flex justify-center gap-3">
          <Link href="/account/orders" className="sf-btn sf-btn-jade">
            My Orders
          </Link>
          <Link href="/shop" className="sf-btn sf-btn-line">
            Continue Shopping
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="px-2.5 pb-20 pt-2.5 lg:px-16 lg:pt-7">
      <section className="on-jade sf-jade sf-framed mx-auto max-w-[1312px] px-6 py-16 text-center sm:py-20">
        {/* A gold arch with a check: the order is set */}
        <div aria-hidden="true" className="sf-hero-arch mx-auto mb-9 flex h-36 w-28 items-end justify-center rounded-t-full border border-gilt-500 pb-7">
          <CheckCircle2 className="h-11 w-11 text-gilt-300" strokeWidth={1.1} />
        </div>
        <h1 className="font-display text-[clamp(2.2rem,1.6rem+2.6vw,3.5rem)] font-normal leading-tight text-ivory">
          Thank you, <em className="text-gilt-300">your order is placed</em>
        </h1>
        <p className="mx-auto mt-5 max-w-lg text-jade-200">
          {paymentPending
            ? 'Your order is placed. We are confirming your payment, which can take a few minutes.'
            : 'Your order has been successfully placed'}
        </p>

        {orderNumber && (
          <div className="mx-auto mt-8 inline-block max-w-full border border-gilt-500/60 px-4 py-4 sm:px-8">
            <p className="sf-eyebrow">Order Number</p>
            {/* Order numbers run to 20 characters: they wrap rather than leave the card on a phone */}
            <p className="mt-1 break-all font-display text-xl text-gilt-300 tabular-nums sm:text-2xl">{orderNumber}</p>
          </div>
        )}

        {deliveryBy && (
          <p className="mt-6 text-jade-200" data-testid="thank-you-delivery">
            Usually delivered <span className="text-gilt-300">{deliveryBy}</span>
          </p>
        )}

        {isGuestOrder ? (
          <>
            <p className="mx-auto mt-8 max-w-md text-sm leading-relaxed text-jade-200">
              We&apos;re emailing your order details{rememberedOrder?.email ? ` to ${rememberedOrder.email}` : ''}, with a private link to follow your order.
            </p>
            {guestAccess ? (
              <GuestLinkBox access={guestAccess} />
            ) : (
              <p className="mx-auto mt-6 max-w-md text-sm text-jade-200">
                Lost the link? <Link href="/find-order" className="sf-link">Find my order</Link>
              </p>
            )}
          </>
        ) : (
          <p className="mx-auto mt-8 max-w-md text-sm leading-relaxed text-jade-200">
            We&apos;ve sent an order confirmation email with details of your order. You can track your order status in your account.
          </p>
        )}

        <div className="mt-10 flex flex-col justify-center gap-3 sm:flex-row">
          {!isGuestOrder && (
            <Link href={`/orders/${orderId}`} className="sf-btn sf-btn-gilt">
              <FileText className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
              View Order Details
            </Link>
          )}
          <Link href="/shop" className="sf-btn sf-btn-line-gilt">
            <Package className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
            Continue Shopping
          </Link>
        </div>
        <Link href="/" className="sf-link mt-6">
          <Home className="mr-2 inline h-3.5 w-3.5" strokeWidth={1.4} aria-hidden="true" />
          Go to Home
        </Link>
      </section>

      {/* The offer hides itself for a signed-in shopper, but stays to confirm an account it made */}
      {isGuestOrder && (
        <div className="px-2">
          {/* Keyed: the details kept for this tab are read after hydration, and fill the form then */}
          <GuestAccountOffer key={rememberedOrder ? 'known' : 'unknown'} email={rememberedOrder?.email ?? ''} name={rememberedOrder?.name ?? ''} />
        </div>
      )}

      <ul className="mx-auto mt-10 grid max-w-3xl gap-6 text-center sm:grid-cols-2">
        {shippingLine && (
          <li>
            <Truck className="mx-auto h-7 w-7 text-gilt-700" strokeWidth={1.2} aria-hidden="true" />
            <p className="mt-2 font-display text-lg text-jade-800">Shipping</p>
            <p className="text-sm text-ink-muted">{shippingLine}</p>
          </li>
        )}
        <li className={shippingLine ? '' : 'sm:col-span-2'}>
          <Lock className="mx-auto h-7 w-7 text-gilt-700" strokeWidth={1.2} aria-hidden="true" />
          <p className="mt-2 font-display text-lg text-jade-800">Secure Payment</p>
          <p className="text-sm text-ink-muted">Your payment details are protected</p>
        </li>
      </ul>
    </div>
  );
}

export default function ThankYouPage() {
  return (
    <Suspense fallback={<div className="min-h-[60vh]" aria-busy="true" />}>
      <ThankYouContent />
    </Suspense>
  );
}
