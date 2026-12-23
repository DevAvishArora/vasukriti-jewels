'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { CheckCircle2, Package, Home, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ClientLayout } from '@/components/client/client-layout';
import { useStoreSettings } from '@/hooks/use-store-settings';
import { freeShippingLine } from '@/lib/pricing';

function ThankYouContent() {
  const searchParams = useSearchParams();
  const { rules } = useStoreSettings();
  const orderId = searchParams.get('orderId') ?? '';
  const orderNumber = searchParams.get('orderNumber') ?? '';
  const paymentPending = searchParams.get('payment') === 'pending';
  const shippingLine = freeShippingLine(rules);

  // Reached without an order (a bookmark, a typed URL): do not claim an order was placed
  if (!orderId) {
    return (
      <ClientLayout>
        <div className="max-w-2xl mx-auto px-4 py-24 text-center space-y-4">
          <h1 className="text-2xl font-light text-gray-900">No order to show</h1>
          <p className="text-gray-600">Your orders are listed in your account.</p>
          <div className="flex gap-4 justify-center">
            <Link href="/account/orders" className="underline">My Orders</Link>
            <Link href="/shop" className="underline">Continue Shopping</Link>
          </div>
        </div>
      </ClientLayout>
    );
  }

  return (
    <ClientLayout>
      <div className="min-h-screen bg-gradient-to-br from-green-50 via-white to-amber-50 py-20 px-4">
        <div className="max-w-2xl mx-auto">
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5 }}
          >
            <Card className="border-2 border-green-200 shadow-xl">
              <CardContent className="p-8 text-center">
                {/* Success Icon */}
                <motion.div
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ delay: 0.2, type: 'spring', stiffness: 200 }}
                  className="mx-auto w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mb-6"
                >
                  <CheckCircle2 className="h-12 w-12 text-green-600" />
                </motion.div>

                {/* Success Message */}
                <motion.h1
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.3 }}
                  className="text-3xl font-bold text-gray-900 mb-3"
                >
                  Thank You for Your Order! 🎉
                </motion.h1>

                <motion.p
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.4 }}
                  className="text-lg text-gray-600 mb-6"
                >
                  {paymentPending
                    ? 'Your order is placed. We are confirming your payment, which can take a few minutes.'
                    : 'Your order has been successfully placed'}
                </motion.p>

                {orderNumber && (
                  <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.5 }}
                    className="bg-amber-50 border-2 border-amber-200 rounded-lg p-4 mb-6"
                  >
                    <p className="text-sm text-gray-600 mb-1">Order Number</p>
                    <p className="text-2xl font-bold text-[#7e1219]">{orderNumber}</p>
                  </motion.div>
                )}

                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.6 }}
                  className="text-gray-600 mb-8"
                >
                  We&apos;ve sent an order confirmation email with details of your order.
                  <br />
                  You can track your order status in your account.
                </motion.p>

                {/* Action Buttons */}
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.7 }}
                  className="flex flex-col sm:flex-row gap-4 justify-center"
                >
                  {orderId && (
                    <Link href={`/orders/${orderId}`}>
                      <Button
                        size="lg"
                        className="w-full sm:w-auto bg-[#7e1219] hover:bg-[#6a0f15]"
                      >
                        <FileText className="h-5 w-5 mr-2" />
                        View Order Details
                      </Button>
                    </Link>
                  )}
                  
                  <Link href="/shop">
                    <Button
                      size="lg"
                      variant="outline"
                      className="w-full sm:w-auto border-2 border-[#7e1219] text-[#7e1219] hover:bg-[#7e1219] hover:text-white"
                    >
                      <Package className="h-5 w-5 mr-2" />
                      Continue Shopping
                    </Button>
                  </Link>

                  <Link href="/">
                    <Button
                      size="lg"
                      variant="ghost"
                      className="w-full sm:w-auto"
                    >
                      <Home className="h-5 w-5 mr-2" />
                      Go to Home
                    </Button>
                  </Link>
                </motion.div>

                {/* Features */}
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.8 }}
                  className="mt-10 pt-8 border-t border-gray-200"
                >
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
                    {shippingLine && (
                      <div>
                        <div className="text-2xl mb-2">🚚</div>
                        <p className="font-semibold text-gray-900">Shipping</p>
                        <p className="text-gray-600">{shippingLine}</p>
                      </div>
                    )}
                    <div>
                      <div className="text-2xl mb-2">🔒</div>
                      <p className="font-semibold text-gray-900">Secure Payment</p>
                      <p className="text-gray-600">100% protected</p>
                    </div>
                  </div>
                </motion.div>

              </CardContent>
            </Card>
          </motion.div>
        </div>
      </div>
    </ClientLayout>
  );
}

export default function ThankYouPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Loading...</div>}>
      <ThankYouContent />
    </Suspense>
  );
}
