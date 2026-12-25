'use client';

import { AlertCircle, Loader2, Truck } from 'lucide-react';
import { estimateRange, type DeliveryCheck } from '@/lib/shipping';

export type DeliveryState =
  | { status: 'idle' }
  | { status: 'checking'; pincode: string }
  | { status: 'done'; result: DeliveryCheck }
  | { status: 'failed'; pincode: string };

/**
 * The checkout's answer to "do you deliver to this PIN code?" (only when the shop has the check):
 * the dates, or a clear stop with a way back to the address when no courier delivers there.
 * A check that could not be made says nothing alarming: the server checks again on ordering.
 */
export function DeliveryNotice({ state, onChangeAddress }: Readonly<{ state: DeliveryState; onChangeAddress: () => void }>) {
  if (state.status === 'idle') return null;
  if (state.status === 'checking') {
    return (
      <p className="mt-5 flex items-center gap-2 text-sm text-ink-muted" role="status" data-testid="checkout-delivery">
        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        Checking delivery to {state.pincode}…
      </p>
    );
  }
  if (state.status === 'failed') return null;

  const { result } = state;
  if (result.serviceable === false) {
    return (
      <div className="mt-5 border border-ruby bg-ruby/5 p-4" role="alert" data-testid="checkout-delivery">
        <p className="flex items-start gap-2 text-ink">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-ruby" strokeWidth={1.5} aria-hidden="true" />
          <span>
            Sorry, we do not deliver to PIN code <span className="tabular-nums">{result.pincode}</span> yet. Please use another delivery address.
          </span>
        </p>
        <button type="button" onClick={onChangeAddress} className="sf-btn sf-btn-line sf-btn-sm mt-3">
          Change address
        </button>
      </div>
    );
  }
  const range = estimateRange(result.estimate);
  if (!range) return null;
  return (
    <p className="mt-5 flex items-start gap-2 text-sm text-ink" data-testid="checkout-delivery">
      <Truck className="mt-0.5 h-4 w-4 shrink-0 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
      <span>
        Delivery to <span className="tabular-nums">{result.pincode}</span> {result.source === 'shiprocket' ? 'by' : 'usually'}{' '}
        <span className="text-jade-800">{range}</span>
      </span>
    </p>
  );
}
