'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import axiosInstance from '@/lib/axios-instance';
import type { Order } from '@/types';
import { errorMessage, errorStatus } from '@/lib/api-error';
import { parseGuestLink, subscribeToHash } from '@/lib/guest-order';
import { useHydrated } from '@/hooks/use-require-auth';
import { OrderDetail } from '@/components/client/orders/order-detail';

const readHash = () => globalThis.window.location.hash;

type LoadState = { status: 'loading' } | { status: 'loaded'; order: Order } | { status: 'failed'; message: string; notFound: boolean };

/**
 * A guest order, opened by its private link (/order-status#<order id>.<token>). The token never
 * leaves the browser except in the JSON body of POST /guest/orders/view.
 */
export default function OrderStatusPage() {
  const hydrated = useHydrated();
  const hash = useSyncExternalStore(subscribeToHash, readHash, () => '');
  const access = parseGuestLink(hash);
  const accessKey = access ? `${access.orderId}.${access.token}` : '';
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    if (!accessKey) return;
    const [orderId, token] = accessKey.split('.');
    let active = true;
    axiosInstance
      .post('/guest/orders/view', { orderId, token })
      .then((response) => {
        if (active) setState({ status: 'loaded', order: response.data.data.order as Order });
      })
      .catch((error) => {
        if (!active) return;
        const status = errorStatus(error);
        setState({
          status: 'failed',
          notFound: status === 404 || status === 400,
          message: errorMessage(error, 'Your order could not be loaded. Please try again.'),
        });
      });
    return () => {
      active = false;
    };
  }, [accessKey]);

  if (!hydrated || (access && state.status === 'loading')) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col items-center px-4 py-16" aria-busy="true">
        <Loader2 className="mb-4 h-12 w-12 animate-spin text-jade-800" strokeWidth={1.5} aria-hidden="true" />
        <p className="text-ink-muted">Loading your order...</p>
      </div>
    );
  }

  if (!access || state.status === 'failed') {
    const notFound = !access || (state.status === 'failed' && state.notFound);
    return (
      <div className="mx-auto max-w-xl space-y-5 px-4 py-24 text-center">
        <h1 className="sf-page-title">{notFound ? 'This order link does not work' : 'Your order could not be loaded'}</h1>
        <p className="text-ink-muted">
          {notFound
            ? 'The link may be incomplete or expired. We can email you a new one.'
            : state.status === 'failed'
              ? state.message
              : ''}
        </p>
        <div className="flex flex-col justify-center gap-3 sm:flex-row">
          <Link href="/find-order" className="sf-btn sf-btn-jade">
            Find my order
          </Link>
          <Link href="/login?redirect=%2Faccount%2Forders" className="sf-btn sf-btn-line">
            Sign in
          </Link>
        </div>
      </div>
    );
  }

  if (state.status !== 'loaded') return null;
  return <OrderDetail order={state.order} guest />;
}
