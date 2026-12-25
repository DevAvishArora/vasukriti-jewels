'use client';

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import Link from 'next/link';
import axiosInstance from '@/lib/axios-instance';
import type { Order } from '@/types';
import { useRequireAuth } from '@/hooks/use-require-auth';
import { errorMessage, errorStatus } from '@/lib/api-error';
import { OrderDetail } from '@/components/client/orders/order-detail';

export default function OrderConfirmationPage() {
  const params = useParams();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { ready } = useRequireAuth();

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

  return <OrderDetail order={order} />;
}
