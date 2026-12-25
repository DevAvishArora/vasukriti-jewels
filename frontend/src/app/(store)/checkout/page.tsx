'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { m, AnimatePresence } from 'framer-motion';
import {
  CheckCircle2,
  CreditCard,
  Truck,
  Package,
  ArrowLeft,
  Loader2,
  AlertCircle,
  Mail,
  Lock,
  Banknote,
  Award,
} from 'lucide-react';
import Image from 'next/image';
import { loaderFor } from '@/lib/image-loader';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useCartStore } from '@/store/cart-store';
import { useAuthStore } from '@/store/auth-store';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { cartSubtotal } from '@/store/cart-store';
import { errorMessage, fieldErrors } from '@/lib/api-error';
import { formatRupees, gstIncludedLine, priceOrder, codRefusal } from '@/lib/pricing';
import { useStoreSettings } from '@/hooks/use-store-settings';
import { useRazorpay } from '@/hooks/useRazorpay';
import { useRequireAuth } from '@/hooks/use-require-auth';
import { useFreshCart } from '@/hooks/use-fresh-cart';
import type { Address } from '@/types/user';

// Form validation schemas
const shippingSchema = z.object({
  fullName: z.string().min(2, 'Full name must be at least 2 characters'),
  phone: z.string().regex(/^[6-9]\d{9}$/, 'Invalid Indian phone number'),
  addressLine1: z.string().min(5, 'Address must be at least 5 characters'),
  addressLine2: z.string().optional(),
  city: z.string().min(2, 'City is required'),
  state: z.string().min(2, 'State is required'),
  pincode: z.string().regex(/^\d{6}$/, 'Pincode must be 6 digits'),
});

type ShippingFormData = z.infer<typeof shippingSchema>;

type CheckoutStep = 'shipping' | 'payment' | 'review';
const STEP_ORDER: readonly CheckoutStep[] = ['shipping', 'payment', 'review'];
const stepUrl = (step: CheckoutStep) => (step === 'shipping' ? '/checkout' : `/checkout?step=${step}`);
/** Placing an order that takes longer than this gets a line saying it is still going. */
const SLOW_ORDER_MS = 6000;
type PaymentMethod = 'cod' | 'razorpay';

/** The server's price for this cart (POST /orders/quote): what the order will be charged. */
interface Quote {
  subtotal: number;
  discount: number;
  couponCode: string | null;
  shippingCharge: number;
  tax: number;
  totalAmount: number;
  cod: { available: boolean; reason: string | null };
}

/** An order created for online payment that has not been paid yet: paying again reuses it. */
interface UnpaidOrder {
  _id: string;
  orderNumber: string;
}

export default function CheckoutPage() {
  const router = useRouter();
  const items = useCartStore((state) => state.items);
  const clearCart = useCartStore((state) => state.clearCart);
  const couponCode = useCartStore((state) => state.couponCode);
  const setCouponCode = useCartStore((state) => state.setCouponCode);
  const { user, isAuthenticated } = useAuthStore();
  // Waits for the stored session before deciding: a logged-in shopper opening /checkout directly
  // used to be sent to the login page. A guest goes to /login?redirect=/checkout.
  const { ready: authReady } = useRequireAuth();
  const { rules, codOffered } = useStoreSettings();
  const { pay } = useRazorpay();
  const [currentStep, setCurrentStep] = useState<CheckoutStep>('shipping');
  // No default: the shopper chooses how to pay
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [shippingData, setShippingData] = useState<ShippingFormData | null>(null);
  const [orderCompleted, setOrderCompleted] = useState(false);
  // The bag's lines at today's prices and stock (the totals come from the server quote)
  useFreshCart(!isProcessing && !orderCompleted);
  const [selectedAddressId, setSelectedAddressId] = useState<string>('');
  const [showNewAddressForm, setShowNewAddressForm] = useState(false);
  // The shopper's saved addresses, read fresh (GET /addresses): the signed-in user in the auth
  // store is a copy from when the site loaded, so an address saved since would be missing.
  // Undefined until known; the stored copy stands in only if the read fails.
  const [fetchedAddresses, setFetchedAddresses] = useState<Address[] | undefined>(undefined);
  const savedAddresses: Address[] = useMemo(() => fetchedAddresses ?? [], [fetchedAddresses]);
  const addressesKnown = fetchedAddresses !== undefined;
  const prefilledAddress = useRef(false);
  const [isResendingEmail, setIsResendingEmail] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  // Only a fault on the way (no answer, a server error, a rate limit) is worth "Try again";
  // a refusal (a piece sold out, a coupon) says the same thing every time
  const [quoteRetryable, setQuoteRetryable] = useState(false);
  const [couponProblem, setCouponProblem] = useState<string | null>(null);
  const [unpaidOrder, setUnpaidOrder] = useState<UnpaidOrder | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);
  // Bumped by "Try again" when the server could not be reached for the order total
  const [quoteAttempt, setQuoteAttempt] = useState(0);
  // An order that is taking long (the server waking up): say it is still going
  const [orderSlow, setOrderSlow] = useState(false);
  // One order per press, whatever the browser does with a double tap
  const placingRef = useRef(false);

  // Until the server answers, the same rules it prices with (GET /settings/public)
  const subtotal = cartSubtotal(items);
  const estimate = priceOrder({ subtotal }, rules);
  const totals = quote ?? { ...estimate, couponCode: null };
  const codUnavailableReason = quote ? quote.cod.reason : codRefusal(estimate.totalAmount, rules);

  // Pieces the bag now knows are sold out (useFreshCart keeps the stock current): they are named
  // at the top with a Remove button, and no order can be placed until they are gone
  const removeItem = useCartStore((state) => state.removeItem);
  const soldOut = items.filter((item) => item.product.stock === 0);

  // Ask the server what this cart will be charged whenever the cart or the coupon changes
  const itemsKey = items.map((item) => `${item.product._id}:${item.quantity}`).join(',');
  useEffect(() => {
    if (!isAuthenticated || items.length === 0 || orderCompleted) return;
    let active = true;
    const lines = items.map((item) => ({ product: item.product._id, quantity: item.quantity }));
    axiosInstance
      .post('/orders/quote', { items: lines, couponCode: couponCode || undefined })
      .then((response) => {
        if (!active) return;
        setQuote(response.data.data as Quote);
        setQuoteError(null);
        setCouponProblem(null);
      })
      .catch((error) => {
        if (!active) return;
        setQuote(null);
        const message = errorMessage(error, 'Your order total could not be calculated');
        const status = (error as { response?: { status?: number } }).response?.status;
        setQuoteRetryable(status === undefined || status >= 500 || status === 429);
        if (fieldErrors(error).couponCode) {
          setCouponProblem(message);
        } else {
          setQuoteError(message);
        }
      });
    return () => {
      active = false;
    };
    // itemsKey stands for items: the effect re-runs when a product or quantity changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsKey, couponCode, isAuthenticated, orderCompleted, quoteAttempt]);

  // A coupon the server will not take is dropped, after telling the shopper why
  const removeCoupon = () => {
    setCouponCode(null);
    setCouponProblem(null);
  };

  // Check if user is verified
  const isUserVerified = user?.isVerified ?? false;

  const {
    register,
    handleSubmit,
    formState: { errors },
    setValue,
  } = useForm<ShippingFormData>({
    resolver: zodResolver(shippingSchema),
  });

  // Redirect if cart is empty (but not if order is being completed), once the stored cart is read
  useEffect(() => {
    if (authReady && items.length === 0 && !isProcessing && !orderCompleted) {
      toast.error('Your cart is empty');
      router.push('/cart');
    }
  }, [authReady, items.length, router, isProcessing, orderCompleted]);

  useEffect(() => {
    if (!authReady || !isAuthenticated) return;
    let active = true;
    axiosInstance
      .get('/addresses')
      .then((response) => {
        const list: unknown = response.data?.data?.addresses;
        if (active) setFetchedAddresses(Array.isArray(list) ? (list as Address[]) : []);
      })
      .catch(() => {
        // Offline or the API waking: fall back to the addresses the stored user carries
        if (active) setFetchedAddresses(useAuthStore.getState().user?.addresses ?? []);
      });
    return () => {
      active = false;
    };
  }, [authReady, isAuthenticated]);

  // Once the addresses are known: choose the default one, or open the form when there is none.
  // Only once, so a later re-render never undoes the shopper's own choice.
  useEffect(() => {
    if (!addressesKnown || prefilledAddress.current) return;
    prefilledAddress.current = true;
    if (savedAddresses.length > 0) {
      const defaultAddress = savedAddresses.find((addr) => addr.isDefault) || savedAddresses[0];
      setShowNewAddressForm(false);
      if (defaultAddress) {
        setSelectedAddressId(defaultAddress._id || '');
        setValue('fullName', defaultAddress.fullName);
        setValue('phone', defaultAddress.phone);
        setValue('addressLine1', defaultAddress.addressLine1);
        setValue('addressLine2', defaultAddress.addressLine2 || '');
        setValue('city', defaultAddress.city);
        setValue('state', defaultAddress.state);
        setValue('pincode', defaultAddress.pincode);
      }
    } else {
      setShowNewAddressForm(true);
    }
  }, [addressesKnown, savedAddresses, setValue]);

  const handleAddressSelect = (addressId: string) => {
    setSelectedAddressId(addressId);
    const address = savedAddresses.find((addr) => addr._id === addressId);
    if (address) {
      setValue('fullName', address.fullName);
      setValue('phone', address.phone);
      setValue('addressLine1', address.addressLine1);
      setValue('addressLine2', address.addressLine2 || '');
      setValue('city', address.city);
      setValue('state', address.state);
      setValue('pincode', address.pincode);
      setShowNewAddressForm(false);
    }
  };

  const steps = [
    { id: 'shipping', label: 'Shipping', icon: Truck },
    { id: 'payment', label: 'Payment', icon: CreditCard },
    { id: 'review', label: 'Review', icon: Package },
  ];

  // Each step is a history entry (/checkout, ?step=payment, ?step=review), so the phone's back
  // button and the browser's go back a step instead of leaving the checkout with the form filled
  const goToStep = (step: CheckoutStep) => {
    setCurrentStep(step);
    globalThis.window.history.pushState(null, '', stepUrl(step));
  };
  // Every step was reached by goToStep from the one before (a reload starts again at the first),
  // so the entries below the current step are exactly the earlier steps
  const backToStep = (step: CheckoutStep) => {
    const back = STEP_ORDER.indexOf(currentStep) - STEP_ORDER.indexOf(step);
    if (back > 0) globalThis.window.history.go(-back);
  };

  // A reload or an old link mid-checkout starts at the first step (the form is empty again)
  useEffect(() => {
    if (globalThis.window.location.search.includes('step=')) {
      globalThis.window.history.replaceState(null, '', '/checkout');
    }
  }, []);

  // Back and forward through the steps; a step whose earlier steps are not done falls back
  useEffect(() => {
    const onPopState = () => {
      const asked = new URLSearchParams(globalThis.window.location.search).get('step');
      if (asked === 'review' && shippingData && paymentMethod) setCurrentStep('review');
      else if ((asked === 'payment' || asked === 'review') && shippingData) setCurrentStep('payment');
      else setCurrentStep('shipping');
    };
    globalThis.window.addEventListener('popstate', onPopState);
    return () => globalThis.window.removeEventListener('popstate', onPopState);
  }, [shippingData, paymentMethod]);

  const onShippingSubmit = (data: ShippingFormData) => {
    setShippingData(data);
    goToStep('payment');
  };

  const handleResendVerificationEmail = async () => {
    try {
      setIsResendingEmail(true);
      const response = await axiosInstance.post('/auth/resend-verification');
      
      if (response.data.success) {
        toast.success('Verification email sent! Please check your inbox.');
      }
    } catch (error: any) {
      const errorMessage = error.response?.data?.message || 'Failed to send verification email';
      toast.error(errorMessage);
    } finally {
      setIsResendingEmail(false);
    }
  };

  const goToThankYou = (order: UnpaidOrder, extra = '') => {
    clearCart();
    setOrderCompleted(true);
    router.push(
      `/thank-you?orderId=${encodeURIComponent(order._id)}&orderNumber=${encodeURIComponent(order.orderNumber)}${extra}`
    );
  };

  /** Opens the payment window for an order that exists and is unpaid. */
  const payOnline = async (order: UnpaidOrder) => {
    const outcome = await pay({
      orderId: order._id,
      orderNumber: order.orderNumber,
      prefill: {
        name: user?.fullName || shippingData?.fullName,
        email: user?.email || '',
        contact: shippingData?.phone,
      },
    });

    switch (outcome.status) {
      case 'paid':
        toast.success('Payment successful! Order placed.');
        goToThankYou(order);
        return;
      case 'pending':
        toast.info(outcome.message);
        goToThankYou(order, '&payment=pending');
        return;
      case 'order-cancelled':
        setUnpaidOrder(null);
        clearCart();
        setOrderCompleted(true);
        toast.error(outcome.message, { duration: 10000 });
        router.push(`/orders/${encodeURIComponent(order._id)}`);
        return;
      case 'dismissed':
        setOrderError(
          `Payment was not completed. Order ${order.orderNumber} is held for 30 minutes: press Pay Now to try again.`
        );
        setIsProcessing(false);
        return;
      case 'failed':
        setOrderError(`${outcome.message} Order ${order.orderNumber} is held for 30 minutes: press Pay Now to try again.`);
        setIsProcessing(false);
        return;
    }
  };

  const handlePlaceOrder = async () => {
    if (placingRef.current) return;
    placingRef.current = true;
    try {
      await placeOrder();
    } finally {
      placingRef.current = false;
      setOrderSlow(false);
    }
  };

  const placeOrder = async () => {
    setOrderError(null);
    if (!shippingData) {
      toast.error('Please complete shipping details');
      backToStep('shipping');
      return;
    }
    if (!paymentMethod) {
      toast.error('Please choose how you want to pay');
      backToStep('payment');
      return;
    }
    if (paymentMethod === 'cod' && codUnavailableReason) {
      setOrderError(codUnavailableReason);
      return;
    }

    // Check if user is verified before allowing order
    if (!isUserVerified) {
      toast.error('Please verify your email address before placing an order');
      return;
    }

    setIsProcessing(true);
    const slowTimer = setTimeout(() => setOrderSlow(true), SLOW_ORDER_MS);

    // An online order created earlier and not paid yet: pay that one rather than ordering twice
    if (paymentMethod === 'razorpay' && unpaidOrder) {
      clearTimeout(slowTimer);
      await payOnline(unpaidOrder);
      return;
    }

    try {
      const orderData = {
        items: items.map((item) => ({
          product: item.product._id,
          quantity: item.quantity,
        })),
        shippingAddress: {
          fullName: shippingData.fullName,
          phone: shippingData.phone,
          addressLine1: shippingData.addressLine1,
          addressLine2: shippingData.addressLine2,
          city: shippingData.city,
          state: shippingData.state,
          pincode: shippingData.pincode,
          label: 'home' as const,
          isDefault: false,
        },
        paymentMethod,
        couponCode: couponCode || undefined,
      };

      const response = await axiosInstance.post('/orders', orderData);
      clearTimeout(slowTimer);
      const order = response.data.data.order as UnpaidOrder;

      if (paymentMethod === 'razorpay') {
        setUnpaidOrder(order);
        await payOnline(order);
      } else {
        toast.success('Order placed successfully!');
        goToThankYou(order);
      }
    } catch (error) {
      clearTimeout(slowTimer);
      // The bag is untouched: it is cleared only once the order exists
      setOrderError(errorMessage(error, 'Failed to place order'));
      setIsProcessing(false);
    }
  };

  if (!authReady || items.length === 0) {
    return null;
  }

  const panel = 'sf-panel p-6 sm:p-8';
  const stepTitle = 'font-display text-[1.75rem] leading-tight text-jade-800';
  const fieldError = 'mt-1.5 text-sm text-ruby';
  const summaryRow = 'flex justify-between items-baseline';
  const stepIndex = steps.findIndex((s) => s.id === currentStep);

  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-20 pt-8 sm:px-6 lg:px-16 lg:pt-12">
      {!isUserVerified && (
        <div role="status" className="mb-8 border border-gilt-500 bg-gilt-100/60 p-5">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-gilt-800" strokeWidth={1.4} aria-hidden="true" />
            <div className="flex-1">
              <h2 className="font-display text-lg text-jade-800">Email Verification Required</h2>
              <p className="mb-3 mt-1 text-sm text-ink">
                You need to verify your email address before you can place an order. Please check your inbox for the verification link.
              </p>
              <button onClick={handleResendVerificationEmail} disabled={isResendingEmail} className="sf-btn sf-btn-line sf-btn-sm">
                {isResendingEmail ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Sending...
                  </>
                ) : (
                  <>
                    <Mail className="h-3.5 w-3.5" strokeWidth={1.4} aria-hidden="true" />
                    Resend Verification Email
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="mb-8 flex items-center justify-between">
        <button
          onClick={() => (currentStep === 'shipping' ? router.back() : backToStep(STEP_ORDER[STEP_ORDER.indexOf(currentStep) - 1]))}
          className="sf-link inline-flex items-center gap-2"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.4} aria-hidden="true" />
          Back
        </button>
        <p className="flex items-center gap-2 text-sm text-ink-muted">
          <Lock className="h-4 w-4 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
          Secure checkout
        </p>
      </div>

      <h1 className="sf-page-title text-center">Checkout</h1>

      {soldOut.length > 0 && (
        <div role="alert" className="mx-auto mt-8 max-w-3xl border border-ruby/40 bg-ruby/5 p-5">
          <p className="font-display text-lg text-ruby">
            {soldOut.length === 1 ? 'A piece in your bag has sold out' : 'Some pieces in your bag have sold out'}
          </p>
          <ul className="mt-3 divide-y divide-rule">
            {soldOut.map((item) => (
              <li key={item.product._id} className="flex items-center justify-between gap-4 py-2">
                <span className="min-w-0 text-ink">{item.product.name}</span>
                <button type="button" onClick={() => removeItem(item.product._id)} className="sf-btn sf-btn-line sf-btn-sm shrink-0">
                  Remove<span className="sr-only"> {item.product.name}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-ink-muted">Remove {soldOut.length === 1 ? 'it' : 'them'} to place your order.</p>
        </div>
      )}

      {/* Progress: three steps joined by a gold hairline */}
      <ol className="mx-auto mb-12 mt-8 flex max-w-xl items-start" aria-label="Checkout steps">
        {steps.map((step, index) => {
          const StepIcon = step.icon;
          const isActive = step.id === currentStep;
          const isCompleted = stepIndex > index;
          return (
            <li key={step.id} className="flex flex-1 items-start" aria-current={isActive ? 'step' : undefined}>
              <div className="flex flex-1 flex-col items-center">
                <span
                  className={`flex h-12 w-12 items-center justify-center rounded-full border transition-colors ${
                    isActive ? 'border-jade-800 bg-jade-800 text-gilt-300' : isCompleted ? 'border-gilt-500 bg-paper text-gilt-700' : 'border-rule bg-paper text-ink-muted'
                  }`}
                >
                  {isCompleted ? <CheckCircle2 className="h-5 w-5" strokeWidth={1.4} aria-hidden="true" /> : <StepIcon className="h-5 w-5" strokeWidth={1.4} aria-hidden="true" />}
                </span>
                <span className={`mt-2 font-label text-xs uppercase tracking-[0.18em] ${isActive || isCompleted ? 'text-jade-800' : 'text-ink-muted'}`}>
                  {step.label}
                </span>
              </div>
              {index < steps.length - 1 && (
                <span aria-hidden="true" className={`mt-6 h-px flex-1 transition-colors ${isCompleted ? 'bg-gilt-500' : 'bg-rule'}`} />
              )}
            </li>
          );
        })}
      </ol>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-14">
        <div>
          <AnimatePresence mode="wait">
            {currentStep === 'shipping' && (
              <m.section
                key="shipping"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                className={panel}
              >
                <h2 className={stepTitle}>Shipping Address</h2>

                {!addressesKnown && <div className="sf-skeleton mt-7 h-28" aria-busy="true" aria-label="Loading your saved addresses" />}

                {savedAddresses.length > 0 && (
                  <div className="mt-7">
                    <h3 className="sf-label">Saved Addresses</h3>
                    <div className="space-y-3" role="radiogroup" aria-label="Saved addresses">
                      {savedAddresses.map((address) => {
                        const selected = selectedAddressId === address._id;
                        return (
                          <div
                            key={address._id}
                            role="radio"
                            aria-checked={selected}
                            tabIndex={0}
                            onClick={() => handleAddressSelect(address._id || '')}
                            onKeyDown={(event) => {
                              // Keyboard users choose an address like a radio button
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                handleAddressSelect(address._id || '');
                              }
                            }}
                            className={`flex cursor-pointer items-start justify-between gap-4 border p-4 transition-colors ${
                              selected ? 'border-jade-800 bg-ivory' : 'border-rule hover:border-gilt-500'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="mb-1 flex items-center gap-2">
                                <p className="font-display text-lg text-jade-800">{address.fullName}</p>
                                {address.isDefault && (
                                  <span className="bg-jade-800 px-2 py-0.5 font-label text-xs uppercase tracking-[0.16em] text-gilt-300">Default</span>
                                )}
                              </div>
                              <p className="text-sm text-ink">
                                {address.addressLine1}
                                {address.addressLine2 && `, ${address.addressLine2}`}
                              </p>
                              <p className="text-sm text-ink">
                                {address.city}, {address.state} - {address.pincode}
                              </p>
                              <p className="mt-1 text-sm text-ink-muted">Phone: {address.phone}</p>
                            </div>
                            <span
                              aria-hidden="true"
                              className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${selected ? 'border-jade-800' : 'border-ink-muted/50'}`}
                            >
                              {selected && <span className="h-2.5 w-2.5 rounded-full bg-jade-800" />}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <button type="button" onClick={() => setShowNewAddressForm(!showNewAddressForm)} className="sf-btn sf-btn-line sf-btn-sm mt-4 w-full">
                      {showNewAddressForm ? 'Cancel' : '+ Add New Address'}
                    </button>
                  </div>
                )}

                {addressesKnown && (showNewAddressForm || savedAddresses.length === 0) && (
                  <form onSubmit={handleSubmit(onShippingSubmit)} className="mt-7 space-y-5" noValidate>
                    <div>
                      <label htmlFor="fullName" className="sf-label">Full Name *</label>
                      <input id="fullName" {...register('fullName')} placeholder="Your full name" autoComplete="name" aria-invalid={!!errors.fullName} className="sf-field" />
                      {errors.fullName && <p className={fieldError}>{errors.fullName.message}</p>}
                    </div>
                    <div>
                      <label htmlFor="phone" className="sf-label">Phone Number *</label>
                      <input id="phone" {...register('phone')} placeholder="10-digit mobile number" inputMode="numeric" autoComplete="tel-national" maxLength={10} aria-invalid={!!errors.phone} className="sf-field" />
                      {errors.phone && <p className={fieldError}>{errors.phone.message}</p>}
                    </div>
                    <div>
                      <label htmlFor="addressLine1" className="sf-label">Address Line 1 *</label>
                      <input id="addressLine1" {...register('addressLine1')} placeholder="House No., Building Name, Street" autoComplete="address-line1" aria-invalid={!!errors.addressLine1} className="sf-field" />
                      {errors.addressLine1 && <p className={fieldError}>{errors.addressLine1.message}</p>}
                    </div>
                    <div>
                      <label htmlFor="addressLine2" className="sf-label">Address Line 2</label>
                      <input id="addressLine2" {...register('addressLine2')} placeholder="Area, Landmark (Optional)" autoComplete="address-line2" className="sf-field" />
                    </div>
                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                      <div>
                        <label htmlFor="city" className="sf-label">City *</label>
                        <input id="city" {...register('city')} placeholder="City" autoComplete="address-level2" aria-invalid={!!errors.city} className="sf-field" />
                        {errors.city && <p className={fieldError}>{errors.city.message}</p>}
                      </div>
                      <div>
                        <label htmlFor="state" className="sf-label">State *</label>
                        <input id="state" {...register('state')} placeholder="State" autoComplete="address-level1" aria-invalid={!!errors.state} className="sf-field" />
                        {errors.state && <p className={fieldError}>{errors.state.message}</p>}
                      </div>
                    </div>
                    <div>
                      <label htmlFor="pincode" className="sf-label">Pincode *</label>
                      <input id="pincode" {...register('pincode')} placeholder="6-digit pincode" inputMode="numeric" autoComplete="postal-code" maxLength={6} aria-invalid={!!errors.pincode} className="sf-field" />
                      {errors.pincode && <p className={fieldError}>{errors.pincode.message}</p>}
                    </div>
                    <button type="submit" className="sf-btn sf-btn-jade w-full">
                      Continue to Payment
                    </button>
                  </form>
                )}

                {!showNewAddressForm && savedAddresses.length > 0 && selectedAddressId && (
                  <button
                    onClick={() => {
                      const address = savedAddresses.find((addr) => addr._id === selectedAddressId);
                      if (address) {
                        onShippingSubmit({
                          fullName: address.fullName,
                          phone: address.phone,
                          addressLine1: address.addressLine1,
                          addressLine2: address.addressLine2 || '',
                          city: address.city,
                          state: address.state,
                          pincode: address.pincode,
                        });
                      }
                    }}
                    className="sf-btn sf-btn-jade mt-6 w-full"
                  >
                    Continue to Payment
                  </button>
                )}
              </m.section>
            )}

            {currentStep === 'payment' && (
              <m.section
                key="payment"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                className={panel}
              >
                <h2 className={stepTitle}>Payment Method</h2>

                <RadioGroup
                  value={paymentMethod ?? ''}
                  onValueChange={(value) => {
                    setPaymentMethod(value as PaymentMethod);
                    setOrderError(null);
                  }}
                  className="mt-7 space-y-3"
                  aria-label="Payment method"
                >
                  {codOffered && (
                    <Label
                      htmlFor="cod"
                      className={`flex cursor-pointer items-start gap-4 border p-5 font-normal transition-colors ${
                        paymentMethod === 'cod' ? 'border-jade-800 bg-ivory' : 'border-rule hover:border-gilt-500'
                      }`}
                    >
                      <RadioGroupItem value="cod" id="cod" className="mt-1 border-jade-800 text-jade-800" />
                      <Banknote className="mt-0.5 h-6 w-6 shrink-0 text-gilt-700" strokeWidth={1.3} aria-hidden="true" />
                      <div className="flex-1">
                        <span className="font-display text-lg text-jade-800">Cash on Delivery</span>
                        <p className="mt-1 text-sm text-ink-muted">Pay with cash when you receive your order</p>
                        {codUnavailableReason && <p className="mt-1 text-sm text-ruby">{codUnavailableReason}</p>}
                      </div>
                    </Label>
                  )}
                  <Label
                    htmlFor="razorpay"
                    className={`flex cursor-pointer items-start gap-4 border p-5 font-normal transition-colors ${
                      paymentMethod === 'razorpay' ? 'border-jade-800 bg-ivory' : 'border-rule hover:border-gilt-500'
                    }`}
                  >
                    <RadioGroupItem value="razorpay" id="razorpay" className="mt-1 border-jade-800 text-jade-800" />
                    <CreditCard className="mt-0.5 h-6 w-6 shrink-0 text-gilt-700" strokeWidth={1.3} aria-hidden="true" />
                    <div className="flex-1">
                      <span className="font-display text-lg text-jade-800">Online Payment</span>
                      <p className="mt-1 text-sm text-ink-muted">Pay securely using UPI, Cards, or Net Banking</p>
                    </div>
                  </Label>
                </RadioGroup>
                {!paymentMethod && <p className="mt-4 text-sm text-ink-muted">Choose how you want to pay.</p>}

                <div className="mt-8 grid grid-cols-2 gap-3">
                  <button onClick={() => backToStep('shipping')} className="sf-btn sf-btn-line">
                    Back
                  </button>
                  <button
                    onClick={() => goToStep('review')}
                    disabled={!paymentMethod || (paymentMethod === 'cod' && !!codUnavailableReason)}
                    className="sf-btn sf-btn-jade"
                  >
                    Review Order
                  </button>
                </div>
              </m.section>
            )}

            {currentStep === 'review' && (
              <m.section
                key="review"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4"
                aria-label="Review your order"
              >
                <div className={panel}>
                  <div className="mb-4 flex items-center justify-between">
                    <h2 className="font-display text-xl text-jade-800">Shipping Address</h2>
                    <button onClick={() => backToStep('shipping')} className="sf-link">
                      Edit
                    </button>
                  </div>
                  {shippingData && (
                    <div className="space-y-0.5 text-sm text-ink">
                      <p className="font-display text-base text-jade-800">{shippingData.fullName}</p>
                      <p>{shippingData.phone}</p>
                      <p>{shippingData.addressLine1}</p>
                      {shippingData.addressLine2 && <p>{shippingData.addressLine2}</p>}
                      <p>
                        {shippingData.city}, {shippingData.state} - {shippingData.pincode}
                      </p>
                    </div>
                  )}
                </div>

                <div className={panel}>
                  <div className="mb-4 flex items-center justify-between">
                    <h2 className="font-display text-xl text-jade-800">Payment Method</h2>
                    <button onClick={() => backToStep('payment')} className="sf-link">
                      Edit
                    </button>
                  </div>
                  <p className="text-sm text-ink">
                    {paymentMethod === 'cod' && 'Cash on Delivery'}
                    {paymentMethod === 'razorpay' && 'Online Payment'}
                    {!paymentMethod && 'Not chosen yet'}
                  </p>
                </div>

                <div className={panel}>
                  <h2 className="mb-4 font-display text-xl text-jade-800">Order Items ({items.length})</h2>
                  <ul className="divide-y divide-rule">
                    {items.map((item) => (
                      <li key={item.product._id} className="flex gap-4 py-4 first:pt-0 last:pb-0">
                        <span className="relative h-20 w-16 flex-shrink-0 overflow-hidden rounded-t-full border border-gilt-500/60 bg-ivory-deep">
                          <Image
                            src={item.product.images?.[0]?.url || '/placeholder-product.jpg'}
                            loader={loaderFor(item.product.images?.[0]?.url)}
                            alt=""
                            fill
                            sizes="64px"
                            className="object-cover"
                          />
                        </span>
                        <div className="flex-1">
                          <h3 className="font-display text-base text-jade-800">{item.product.name}</h3>
                          <p className="mt-1 text-xs text-ink-muted">Qty: {item.quantity}</p>
                        </div>
                        <p className="sf-price text-sm">₹{(item.price * item.quantity).toLocaleString('en-IN')}</p>
                      </li>
                    ))}
                  </ul>
                </div>

                {(orderError || quoteError) && (
                  <div role="alert" className="border border-ruby/40 bg-ruby/5 p-4 text-sm text-ruby">
                    {orderError || quoteError}
                    {!orderError && quoteError && quoteRetryable && (
                      <button type="button" onClick={() => setQuoteAttempt((n) => n + 1)} className="sf-link ml-3 text-ruby">
                        Try again
                      </button>
                    )}
                  </div>
                )}
                {orderSlow && isProcessing && (
                  <p role="status" className="text-sm text-ink-muted">
                    Still placing your order: the shop is taking longer than usual. Please keep this page open.
                  </p>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <button onClick={() => backToStep('payment')} className="sf-btn sf-btn-line" disabled={isProcessing}>
                    Back
                  </button>
                  <button
                    onClick={handlePlaceOrder}
                    className="sf-btn sf-btn-jade"
                    disabled={isProcessing || !isUserVerified || !paymentMethod || !!quoteError || soldOut.length > 0}
                    title={!isUserVerified ? 'Please verify your email to place an order' : ''}
                  >
                    {isProcessing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Placing Order...
                      </>
                    ) : !isUserVerified ? (
                      <>
                        <AlertCircle className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
                        Email Verification Required
                      </>
                    ) : unpaidOrder && paymentMethod === 'razorpay' ? (
                      'Pay Now'
                    ) : (
                      'Place Order'
                    )}
                  </button>
                </div>
              </m.section>
            )}
          </AnimatePresence>
        </div>

        <aside aria-labelledby="checkout-summary-heading">
          <div className="sf-panel space-y-6 p-6 sm:p-8 lg:sticky lg:top-8">
            <h2 id="checkout-summary-heading" className="font-display text-2xl text-jade-800">
              Order Summary
            </h2>

            <div className="space-y-3 border-t border-rule pt-6 text-[0.95rem]" data-testid="checkout-summary">
              <div className={summaryRow}>
                <span className="text-ink-muted">
                  Subtotal ({items.length} {items.length === 1 ? 'item' : 'items'})
                </span>
                <span className="tabular-nums" data-testid="summary-subtotal">{formatRupees(totals.subtotal)}</span>
              </div>
              {totals.discount > 0 && (
                <div className={summaryRow}>
                  <span className="text-ink-muted">Discount{totals.couponCode ? ` (${totals.couponCode})` : ''}</span>
                  <span className="tabular-nums text-jade-800" data-testid="summary-discount">-{formatRupees(totals.discount)}</span>
                </div>
              )}
              <div className={summaryRow}>
                <span className="text-ink-muted">Shipping</span>
                <span className="tabular-nums" data-testid="summary-shipping">
                  {totals.shippingCharge === 0 ? 'Free' : formatRupees(totals.shippingCharge)}
                </span>
              </div>
              <div className={`${summaryRow} border-t border-rule pt-4`}>
                <span className="font-display text-xl text-jade-800">Total</span>
                <span className="sf-price text-xl" data-testid="summary-total">{formatRupees(totals.totalAmount)}</span>
              </div>
              <p className="text-xs text-ink-muted" data-testid="summary-gst">{gstIncludedLine(totals.tax)}</p>
              {!quote && !quoteError && <p className="text-xs text-ink-muted">Checking the final amount…</p>}
              {/* Every step shows it: the order cannot be placed until the server prices it */}
              {quoteError && (
                <p className="text-xs text-ruby" data-testid="summary-quote-error">
                  {quoteError}{' '}
                  {quoteRetryable && (
                    <button type="button" onClick={() => setQuoteAttempt((n) => n + 1)} className="underline">
                      Try again
                    </button>
                  )}
                </p>
              )}
              {couponCode && couponProblem && (
                <div className="space-y-1 text-xs text-ruby" role="alert">
                  <p>
                    Coupon {couponCode} was not applied: {couponProblem}
                  </p>
                  <button type="button" onClick={removeCoupon} className="underline">
                    Remove coupon
                  </button>
                </div>
              )}
            </div>

            <ul className="space-y-2.5 border-t border-rule pt-6 text-sm text-ink-muted">
              <li className="flex items-center gap-2.5">
                <Lock className="h-4 w-4 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
                Secure checkout
              </li>
              <li className="flex items-center gap-2.5">
                <Award className="h-4 w-4 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
                100% authentic products
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
