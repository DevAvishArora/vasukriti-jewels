'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CheckCircle2,
  CreditCard,
  Truck,
  Package,
  ArrowLeft,
  Loader2,
  AlertCircle,
  Mail,
} from 'lucide-react';
import Image from 'next/image';
import { ClientLayout } from '@/components/client/client-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
  const [selectedAddressId, setSelectedAddressId] = useState<string>('');
  const [showNewAddressForm, setShowNewAddressForm] = useState(false);
  const [isResendingEmail, setIsResendingEmail] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [couponProblem, setCouponProblem] = useState<string | null>(null);
  const [unpaidOrder, setUnpaidOrder] = useState<UnpaidOrder | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);

  // Until the server answers, the same rules it prices with (GET /settings/public)
  const subtotal = cartSubtotal(items);
  const estimate = priceOrder({ subtotal }, rules);
  const totals = quote ?? { ...estimate, couponCode: null };
  const codUnavailableReason = quote ? quote.cod.reason : codRefusal(estimate.totalAmount, rules);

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
  }, [itemsKey, couponCode, isAuthenticated, orderCompleted]);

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

  // Pre-fill form with user's default address
  useEffect(() => {
    if (user?.addresses && user.addresses.length > 0) {
      const defaultAddress = user.addresses.find((addr) => addr.isDefault) || user.addresses[0];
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
  }, [user, setValue]);

  const handleAddressSelect = (addressId: string) => {
    setSelectedAddressId(addressId);
    const address = user?.addresses?.find((addr) => addr._id === addressId);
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

  const onShippingSubmit = (data: ShippingFormData) => {
    setShippingData(data);
    setCurrentStep('payment');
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
    setOrderError(null);
    if (!shippingData) {
      toast.error('Please complete shipping details');
      setCurrentStep('shipping');
      return;
    }
    if (!paymentMethod) {
      toast.error('Please choose how you want to pay');
      setCurrentStep('payment');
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

    // An online order created earlier and not paid yet: pay that one rather than ordering twice
    if (paymentMethod === 'razorpay' && unpaidOrder) {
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
      const order = response.data.data.order as UnpaidOrder;

      if (paymentMethod === 'razorpay') {
        setUnpaidOrder(order);
        await payOnline(order);
      } else {
        toast.success('Order placed successfully!');
        goToThankYou(order);
      }
    } catch (error) {
      setOrderError(errorMessage(error, 'Failed to place order'));
      setIsProcessing(false);
    }
  };

  if (!authReady || items.length === 0) {
    return null;
  }

  return (
    <ClientLayout>
      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Email Verification Warning */}
        {!isUserVerified && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-6 bg-amber-50 border border-amber-200 rounded-lg p-4"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <h3 className="font-medium text-amber-900 mb-1">
                  Email Verification Required
                </h3>
                <p className="text-sm text-amber-800 mb-3">
                  You need to verify your email address before you can place an order. 
                  Please check your inbox for the verification link.
                </p>
                <Button
                  onClick={handleResendVerificationEmail}
                  disabled={isResendingEmail}
                  size="sm"
                  variant="outline"
                  className="text-amber-700 border-amber-300 hover:bg-amber-100"
                >
                  {isResendingEmail ? (
                    <>
                      <Loader2 className="h-3 w-3 mr-2 animate-spin" />
                      Sending...
                    </>
                  ) : (
                    <>
                      <Mail className="h-3 w-3 mr-2" />
                      Resend Verification Email
                    </>
                  )}
                </Button>
              </div>
            </div>
          </motion.div>
        )}

        {/* Back Button */}
        <Button
          variant="ghost"
          onClick={() => router.back()}
          className="mb-6"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back
        </Button>

        {/* Progress Steps */}
        <div className="mb-8">
          <div className="flex items-center justify-between max-w-2xl mx-auto">
            {steps.map((step, index) => {
              const StepIcon = step.icon;
              const isActive = step.id === currentStep;
              const isCompleted =
                steps.findIndex((s) => s.id === currentStep) > index;

              let stepClasses = 'bg-white border-gray-200 text-gray-500';
              if (isCompleted) {
                stepClasses = 'border-gray-400 text-gray-500';
              } else if (isActive) {
                stepClasses = 'border-gray-900 text-gray-900';
              }

              return (
                <div key={step.id} className="flex items-center flex-1">
                  <div className="flex flex-col items-center flex-1">
                    <div
                      className={`flex items-center justify-center w-12 h-12 border-2 transition-colors ${stepClasses}`}
                    >
                      {isCompleted ? (
                        <CheckCircle2 className="h-5 w-5" />
                      ) : (
                        <StepIcon className="h-5 w-5" />
                      )}
                    </div>
                    <span
                      className={`mt-2 text-xs font-light uppercase tracking-wider ${
                        isActive || isCompleted
                          ? 'text-gray-900'
                          : 'text-gray-500'
                      }`}
                    >
                      {step.label}
                    </span>
                  </div>
                  {index < steps.length - 1 && (
                    <div
                      className={`h-px flex-1 mx-4 transition-colors ${
                        isCompleted ? 'bg-gray-400' : 'bg-gray-200'
                      }`}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main Content */}
          <div className="lg:col-span-2">
            <AnimatePresence mode="wait">
              {/* Shipping Step */}
              {currentStep === 'shipping' && (
                <motion.div
                  key="shipping"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="bg-white border border-gray-100 p-8"
                >
                  <h2 className="text-2xl font-light text-gray-900 mb-8 tracking-wide">
                    Shipping Address
                  </h2>

                  {/* Saved Addresses */}
                  {user?.addresses && user.addresses.length > 0 && (
                    <div className="mb-8">
                      <h3 className="text-sm font-medium text-gray-700 mb-4">
                        Saved Addresses
                      </h3>
                      <div className="space-y-3" role="radiogroup" aria-label="Saved addresses">
                        {user.addresses.map((address) => (
                          <div
                            key={address._id}
                            role="radio"
                            aria-checked={selectedAddressId === address._id}
                            tabIndex={0}
                            onClick={() => handleAddressSelect(address._id || '')}
                            onKeyDown={(event) => {
                              // Keyboard users choose an address like a radio button
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                handleAddressSelect(address._id || '');
                              }
                            }}
                            className={`border-2 p-4 cursor-pointer transition-all ${
                              selectedAddressId === address._id
                                ? 'border-[#7e1219] bg-red-50/30'
                                : 'border-gray-200 hover:border-gray-300'
                            }`}
                          >
                            <div className="flex items-start justify-between">
                              <div className="flex-1">
                                <div className="flex items-center gap-2 mb-2">
                                  <p className="font-medium text-gray-900">
                                    {address.fullName}
                                  </p>
                                  {address.isDefault && (
                                    <span className="text-xs bg-[#7e1219] text-white px-2 py-0.5 rounded">
                                      Default
                                    </span>
                                  )}
                                </div>
                                <p className="text-sm text-gray-600">
                                  {address.addressLine1}
                                  {address.addressLine2 && `, ${address.addressLine2}`}
                                </p>
                                <p className="text-sm text-gray-600">
                                  {address.city}, {address.state} - {address.pincode}
                                </p>
                                <p className="text-sm text-gray-600 mt-1">
                                  Phone: {address.phone}
                                </p>
                              </div>
                              <div className="ml-4">
                                <div
                                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                                    selectedAddressId === address._id
                                      ? 'border-[#7e1219]'
                                      : 'border-gray-300'
                                  }`}
                                >
                                  {selectedAddressId === address._id && (
                                    <div className="w-3 h-3 rounded-full bg-[#7e1219]" />
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setShowNewAddressForm(!showNewAddressForm)}
                        className="mt-4 w-full"
                      >
                        {showNewAddressForm ? 'Cancel' : '+ Add New Address'}
                      </Button>
                    </div>
                  )}

                  {/* Address Form */}
                  {(showNewAddressForm || !user?.addresses || user.addresses.length === 0) && (
                    <form
                      onSubmit={handleSubmit(onShippingSubmit)}
                      className="space-y-4"
                    >
                    <div>
                      <Label htmlFor="fullName" className="text-xs font-light uppercase tracking-wider text-gray-600">Full Name *</Label>
                      <Input
                        id="fullName"
                        {...register('fullName')}
                        placeholder="John Doe"
                      />
                      {errors.fullName && (
                        <p className="text-sm text-red-600 mt-1">
                          {errors.fullName.message}
                        </p>
                      )}
                    </div>

                    <div>
                      <Label htmlFor="phone">Phone Number *</Label>
                      <Input
                        id="phone"
                        {...register('phone')}
                        placeholder="9876543210"
                        maxLength={10}
                      />
                      {errors.phone && (
                        <p className="text-sm text-red-600 mt-1">
                          {errors.phone.message}
                        </p>
                      )}
                    </div>

                    <div>
                      <Label htmlFor="addressLine1">Address Line 1 *</Label>
                      <Input
                        id="addressLine1"
                        {...register('addressLine1')}
                        placeholder="House No., Building Name, Street"
                      />
                      {errors.addressLine1 && (
                        <p className="text-sm text-red-600 mt-1">
                          {errors.addressLine1.message}
                        </p>
                      )}
                    </div>

                    <div>
                      <Label htmlFor="addressLine2">Address Line 2</Label>
                      <Input
                        id="addressLine2"
                        {...register('addressLine2')}
                        placeholder="Area, Landmark (Optional)"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label htmlFor="city">City *</Label>
                        <Input
                          id="city"
                          {...register('city')}
                          placeholder="Mumbai"
                        />
                        {errors.city && (
                          <p className="text-sm text-red-600 mt-1">
                            {errors.city.message}
                          </p>
                        )}
                      </div>

                      <div>
                        <Label htmlFor="state">State *</Label>
                        <Input
                          id="state"
                          {...register('state')}
                          placeholder="Maharashtra"
                        />
                        {errors.state && (
                          <p className="text-sm text-red-600 mt-1">
                            {errors.state.message}
                          </p>
                        )}
                      </div>
                    </div>

                    <div>
                      <Label htmlFor="pincode">Pincode *</Label>
                      <Input
                        id="pincode"
                        {...register('pincode')}
                        placeholder="400001"
                        maxLength={6}
                      />
                      {errors.pincode && (
                        <p className="text-sm text-red-600 mt-1">
                          {errors.pincode.message}
                        </p>
                      )}
                    </div>

                    <Button 
                      type="submit" 
                      className="w-full h-12 text-white text-xs tracking-wider uppercase font-light" 
                      size="lg"
                      style={{ backgroundColor: '#7e1219' }}
                    >
                      Continue to Payment
                    </Button>
                  </form>
                  )}

                  {/* Continue button for saved address */}
                  {!showNewAddressForm && user?.addresses && user.addresses.length > 0 && selectedAddressId && (
                    <Button
                      onClick={() => {
                        const address = user.addresses?.find((addr) => addr._id === selectedAddressId);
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
                      className="w-full h-12 text-white text-xs tracking-wider uppercase font-light"
                      size="lg"
                      style={{ backgroundColor: '#7e1219' }}
                    >
                      Continue to Payment
                    </Button>
                  )}
                </motion.div>
              )}

              {/* Payment Step */}
              {currentStep === 'payment' && (
                <motion.div
                  key="payment"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="bg-white border border-gray-100 p-8"
                >
                  <h2 className="text-2xl font-light text-gray-900 mb-8 tracking-wide">
                    Payment Method
                  </h2>

                  <RadioGroup
                    value={paymentMethod ?? ''}
                    onValueChange={(value) => {
                      setPaymentMethod(value as PaymentMethod);
                      setOrderError(null);
                    }}
                    className="space-y-4"
                    aria-label="Payment method"
                  >
                    {codOffered && (
                      <Label
                        htmlFor="cod"
                        className={`flex items-start space-x-3 p-4 border-2 rounded-lg transition-colors cursor-pointer ${
                          paymentMethod === 'cod' ? 'border-[#7e1219]' : 'border-gray-200 hover:border-gray-400'
                        }`}
                      >
                        <RadioGroupItem value="cod" id="cod" />
                        <div className="flex-1">
                          <span className="text-base font-medium">Cash on Delivery</span>
                          <p className="text-sm text-gray-600 mt-1 font-normal">
                            Pay with cash when you receive your order
                          </p>
                          {codUnavailableReason && (
                            <p className="text-sm text-red-600 mt-1 font-normal">{codUnavailableReason}</p>
                          )}
                        </div>
                      </Label>
                    )}

                    <Label
                      htmlFor="razorpay"
                      className={`flex items-start space-x-3 p-4 border-2 rounded-lg transition-colors cursor-pointer ${
                        paymentMethod === 'razorpay' ? 'border-[#7e1219]' : 'border-gray-200 hover:border-gray-400'
                      }`}
                    >
                      <RadioGroupItem value="razorpay" id="razorpay" />
                      <div className="flex-1">
                        <span className="text-base font-medium">Online Payment</span>
                        <p className="text-sm text-gray-600 mt-1 font-normal">
                          Pay securely using UPI, Cards, or Net Banking
                        </p>
                      </div>
                    </Label>
                  </RadioGroup>
                  {!paymentMethod && (
                    <p className="text-sm text-gray-600 mt-4">Choose how you want to pay.</p>
                  )}

                  <div className="flex gap-4 mt-8">
                    <Button
                      variant="outline"
                      onClick={() => setCurrentStep('shipping')}
                      className="flex-1 h-12 border-gray-200 text-xs tracking-wider uppercase font-light"
                    >
                      Back
                    </Button>
                    <Button
                      onClick={() => setCurrentStep('review')}
                      disabled={!paymentMethod || (paymentMethod === 'cod' && !!codUnavailableReason)}
                      className="flex-1 h-12 text-white text-xs tracking-wider uppercase font-light"
                      style={{ backgroundColor: '#7e1219' }}
                    >
                      Review Order
                    </Button>
                  </div>
                </motion.div>
              )}

              {/* Review Step */}
              {currentStep === 'review' && (
                <motion.div
                  key="review"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-6"
                >
                  {/* Shipping Address Review */}
                  <div className="bg-white border border-gray-100 p-6">
                    <div className="flex items-center justify-between mb-6">
                      <h3 className="text-base font-light text-gray-900 uppercase tracking-wider">
                        Shipping Address
                      </h3>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setCurrentStep('shipping')}
                      >
                        Edit
                      </Button>
                    </div>
                    {shippingData && (
                      <div className="text-gray-600 space-y-1 text-sm font-light">
                        <p className="font-light text-gray-900">{shippingData.fullName}</p>
                        <p>{shippingData.phone}</p>
                        <p>{shippingData.addressLine1}</p>
                        {shippingData.addressLine2 && (
                          <p>{shippingData.addressLine2}</p>
                        )}
                        <p>
                          {shippingData.city}, {shippingData.state} -{' '}
                          {shippingData.pincode}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Payment Method Review */}
                  <div className="bg-white border border-gray-100 p-6">
                    <div className="flex items-center justify-between mb-6">
                      <h3 className="text-base font-light text-gray-900 uppercase tracking-wider">
                        Payment Method
                      </h3>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setCurrentStep('payment')}
                        className="text-xs uppercase tracking-wider"
                      >
                        Edit
                      </Button>
                    </div>
                    <p className="text-gray-600 font-light text-sm">
                      {paymentMethod === 'cod' && 'Cash on Delivery'}
                      {paymentMethod === 'razorpay' && 'Online Payment'}
                      {!paymentMethod && 'Not chosen yet'}
                    </p>
                  </div>

                  {/* Order Items */}
                  <div className="bg-white border border-gray-100 p-6">
                    <h3 className="text-base font-light text-gray-900 uppercase tracking-wider mb-6">
                      Order Items ({items.length})
                    </h3>
                    <div className="space-y-4">
                      {items.map((item) => (
                        <div
                          key={item.product._id}
                          className="flex gap-4 pb-4 border-b border-gray-100 last:border-0"
                        >
                          <div className="relative h-20 w-20 flex-shrink-0 overflow-hidden bg-gray-50">
                            <Image
                              src={
                                item.product.images?.[0]?.url ||
                                '/placeholder-product.jpg'
                              }
                              alt={item.product.name}
                              fill
                              className="object-cover"
                            />
                          </div>
                          <div className="flex-1">
                            <h4 className="font-light text-gray-900 text-sm">
                              {item.product.name}
                            </h4>
                            <p className="text-xs text-gray-500 mt-1 font-light">
                              Qty: {item.quantity}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="font-light text-gray-900 text-sm">
                              ₹{(item.price * item.quantity).toLocaleString('en-IN')}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {(orderError || quoteError) && (
                    <div role="alert" className="border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                      {orderError || quoteError}
                    </div>
                  )}

                  {/* Place Order Button */}
                  <div className="flex gap-4">
                    <Button
                      variant="outline"
                      onClick={() => setCurrentStep('payment')}
                      className="flex-1 h-12 border-gray-200 text-xs tracking-wider uppercase font-light"
                      disabled={isProcessing}
                    >
                      Back
                    </Button>
                    <Button
                      onClick={handlePlaceOrder}
                      className="flex-1 h-12 text-white text-xs tracking-wider uppercase font-light"
                      style={{ backgroundColor: '#7e1219' }}
                      size="lg"
                      disabled={isProcessing || !isUserVerified || !paymentMethod || !!quoteError}
                      title={!isUserVerified ? 'Please verify your email to place an order' : ''}
                    >
                      {isProcessing ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Placing Order...
                        </>
                      ) : !isUserVerified ? (
                        <>
                          <AlertCircle className="h-4 w-4 mr-2" />
                          Email Verification Required
                        </>
                      ) : unpaidOrder && paymentMethod === 'razorpay' ? (
                        'Pay Now'
                      ) : (
                        'Place Order'
                      )}
                    </Button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Order Summary Sidebar */}
          <div className="lg:col-span-1">
            <div className="bg-gray-50 border border-gray-100 p-8 sticky top-24 space-y-6">
              <h3 className="text-xl font-light text-gray-900 tracking-wide">
                Order Summary
              </h3>

              <div className="space-y-4 border-t border-gray-200 pt-6" data-testid="checkout-summary">
                <div className="flex justify-between text-gray-600 font-light">
                  <span className="text-xs uppercase tracking-wider">Subtotal ({items.length} {items.length === 1 ? 'item' : 'items'})</span>
                  <span className="text-sm" data-testid="summary-subtotal">{formatRupees(totals.subtotal)}</span>
                </div>

                {totals.discount > 0 && (
                  <div className="flex justify-between text-gray-600 font-light">
                    <span className="text-xs uppercase tracking-wider">
                      Discount{totals.couponCode ? ` (${totals.couponCode})` : ''}
                    </span>
                    <span className="text-sm" data-testid="summary-discount">-{formatRupees(totals.discount)}</span>
                  </div>
                )}

                <div className="flex justify-between text-gray-600 font-light">
                  <span className="text-xs uppercase tracking-wider">Shipping</span>
                  <span className="text-sm" data-testid="summary-shipping">
                    {totals.shippingCharge === 0 ? (
                      <span className="text-gray-600 font-light">Free</span>
                    ) : (
                      formatRupees(totals.shippingCharge)
                    )}
                  </span>
                </div>

                <div className="flex justify-between text-base font-light text-gray-900 border-t border-gray-200 pt-4">
                  <span className="uppercase tracking-wider">Total</span>
                  <span data-testid="summary-total">{formatRupees(totals.totalAmount)}</span>
                </div>
                <p className="text-xs text-gray-500" data-testid="summary-gst">{gstIncludedLine(totals.tax)}</p>
                {!quote && !quoteError && (
                  <p className="text-xs text-gray-500">Checking the final amount…</p>
                )}
                {couponCode && couponProblem && (
                  <div className="text-xs text-red-600 space-y-1" role="alert">
                    <p>Coupon {couponCode} was not applied: {couponProblem}</p>
                    <button type="button" onClick={removeCoupon} className="underline">
                      Remove coupon
                    </button>
                  </div>
                )}
              </div>

              {/* Trust Badges */}
              <div className="border-t border-gray-200 pt-6 space-y-3 text-xs text-gray-500 font-light">
                <p className="flex items-center gap-2">
                  <span className="text-gray-500">✓</span>
                  Secure checkout
                </p>
                <p className="flex items-center gap-2">
                  <span className="text-gray-500">✓</span>
                  100% authentic products
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </ClientLayout>
  );
}
