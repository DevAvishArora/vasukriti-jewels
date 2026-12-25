'use client';

import { useCallback, useState } from 'react';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage, errorStatus } from '@/lib/api-error';

interface RazorpaySuccessResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayInstance {
  open: () => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

/** How a payment attempt ended. */
export type PaymentOutcome =
  | { status: 'paid' }
  /** Razorpay authorised the payment but has not captured it yet: the order is completed by webhook. */
  | { status: 'pending'; message: string }
  /** The order was cancelled (for example unpaid for too long): the payment is recorded for a refund. */
  | { status: 'order-cancelled'; message: string }
  /** The shopper closed the payment window. */
  | { status: 'dismissed' }
  | { status: 'failed'; message: string };

export interface PayOptions {
  /** Our order's _id: the server charges that order's own total, never an amount from here. */
  orderId: string;
  orderNumber: string;
  prefill?: { name?: string; email?: string; contact?: string };
  /** A guest order's private-link token: the guest payment routes need it with the order id. */
  guestToken?: string;
}

const SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js';
let scriptPromise: Promise<void> | null = null;

function loadRazorpayScript(): Promise<void> {
  if (globalThis.window?.Razorpay) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = SCRIPT_URL;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        scriptPromise = null;
        script.remove();
        reject(new Error('The payment gateway could not be loaded. Check your connection and try again.'));
      };
      document.body.appendChild(script);
    });
  }
  return scriptPromise;
}

/** Asks the server to verify a payment Razorpay reported as successful. */
async function verifyPayment(orderId: string, response: RazorpaySuccessResponse, guestToken?: string): Promise<PaymentOutcome> {
  try {
    const verify = guestToken
      ? await axiosInstance.post('/guest/payment/verify', { ...response, orderId, token: guestToken })
      : await axiosInstance.post('/payment/verify', { ...response, orderId });
    if (verify.status === 202 || verify.data?.data?.paymentStatus === 'pending') {
      return {
        status: 'pending',
        message: verify.data?.message || 'Your payment is being confirmed. This can take a few minutes.',
      };
    }
    return { status: 'paid' };
  } catch (error) {
    if (errorStatus(error) === 409) {
      return {
        status: 'order-cancelled',
        message: errorMessage(error, 'This order was cancelled. Your payment will be refunded.'),
      };
    }
    return { status: 'failed', message: errorMessage(error, 'We could not confirm your payment.') };
  }
}

/** Opens Razorpay Checkout for one of our orders and resolves with how the attempt ended. */
export function useRazorpay() {
  const [isPaying, setIsPaying] = useState(false);

  const pay = useCallback(async ({ orderId, orderNumber, prefill, guestToken }: PayOptions): Promise<PaymentOutcome> => {
    setIsPaying(true);
    try {
      await loadRazorpayScript();
      const { data } = guestToken
        ? await axiosInstance.post('/guest/payment/create-order', { orderId, token: guestToken })
        : await axiosInstance.post('/payment/create-order', { orderId });
      const { id: razorpayOrderId, amount, currency } = data.data;
      const Razorpay = globalThis.window.Razorpay;
      if (!Razorpay) throw new Error('The payment gateway could not be loaded.');

      return await new Promise<PaymentOutcome>((resolve) => {
        const checkout = new Razorpay({
          key: data.keyId,
          amount,
          currency,
          name: 'Vasukriti Jewels',
          description: `Order #${orderNumber}`,
          order_id: razorpayOrderId,
          prefill: prefill ?? {},
          theme: { color: '#7e1219' },
          modal: {
            ondismiss: () => resolve({ status: 'dismissed' }),
          },
          handler: (response: RazorpaySuccessResponse) => {
            verifyPayment(orderId, response, guestToken).then(resolve);
          },
        });
        checkout.open();
      });
    } catch (error) {
      return { status: 'failed', message: errorMessage(error, 'Payment could not be started.') };
    } finally {
      setIsPaying(false);
    }
  }, []);

  return { pay, isPaying };
}
