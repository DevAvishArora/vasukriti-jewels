'use client';

import { ExternalLink, Truck } from 'lucide-react';
import type { OrderTracking } from '@/lib/shipping';

const ICON = { strokeWidth: 1.5, 'aria-hidden': true } as const;

const longDate = (value: string) =>
  new Date(value).toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Kolkata' });
const when = (value: string) =>
  new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/**
 * The delivery of one order, for its customer (account order page and guest private link): the
 * courier, the tracking number with a link to the courier's tracking page, the expected date and
 * each scan, newest first. Before a courier has the order it says what happens next instead.
 */
export function TrackingTimeline({
  tracking,
  orderStatus,
}: Readonly<{ tracking: OrderTracking | null | undefined; orderStatus: string }>) {
  if (orderStatus === 'cancelled') return null;

  return (
    <section className="bg-paper border border-rule p-6" aria-labelledby="tracking-heading" data-testid="order-tracking">
      <h2 id="tracking-heading" className="font-display font-normal text-jade-800 text-lg mb-4 flex items-center gap-2">
        <Truck className="h-5 w-5 text-jade-800" {...ICON} />
        Delivery
      </h2>

      {!tracking ? (
        <p className="text-ink-muted" data-testid="tracking-empty">
          {orderStatus === 'delivered'
            ? 'This order has been delivered.'
            : 'We are preparing your order. Once a courier collects it, you can follow it here with its tracking number.'}
        </p>
      ) : (
        <div className="space-y-5">
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {tracking.statusLabel && (
              <div className="sm:col-span-2">
                <dt className="text-xs text-ink-muted">Status</dt>
                <dd className="text-lg text-jade-800" data-testid="tracking-status">
                  {tracking.statusLabel}
                </dd>
              </div>
            )}
            {tracking.courierName && (
              <div>
                <dt className="text-xs text-ink-muted">Courier</dt>
                <dd data-testid="tracking-courier">{tracking.courierName}</dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-ink-muted">Tracking number</dt>
              <dd className="tabular-nums break-all" data-testid="tracking-awb">
                {tracking.awb}
              </dd>
            </div>
            {tracking.deliveredAt ? (
              <div>
                <dt className="text-xs text-ink-muted">Delivered</dt>
                <dd>{longDate(tracking.deliveredAt)}</dd>
              </div>
            ) : (
              tracking.expectedDelivery && (
                <div>
                  <dt className="text-xs text-ink-muted">Expected delivery</dt>
                  <dd data-testid="tracking-expected">{longDate(tracking.expectedDelivery)}</dd>
                </div>
              )
            )}
          </dl>

          {tracking.trackUrl && (
            <a
              href={tracking.trackUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="sf-btn sf-btn-line sf-btn-sm w-full sm:w-auto"
              data-testid="tracking-link"
            >
              Track on the courier&apos;s page
              <ExternalLink className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          )}

          {tracking.events.length > 0 ? (
            <ol className="space-y-0" aria-label="Tracking updates, newest first" data-testid="tracking-events">
              {tracking.events.map((event, index) => (
                <li key={`${event.at}-${index}`} className="relative grid grid-cols-[14px_1fr] gap-3 pb-4 last:pb-0">
                  <span className="relative flex justify-center" aria-hidden="true">
                    <span className={`mt-1.5 h-2 w-2 rotate-45 ${index === 0 ? 'bg-jade-800' : 'bg-gilt-500'}`} />
                    {index !== tracking.events.length - 1 && <span className="absolute top-4 bottom-[-1rem] w-px bg-rule" />}
                  </span>
                  <div className="min-w-0">
                    <p className={index === 0 ? 'text-ink' : 'text-ink-muted'}>{event.label}</p>
                    <p className="text-sm text-ink-muted">
                      <time dateTime={event.at}>{when(event.at)}</time>
                      {event.location && <> · {event.location}</>}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-ink-muted">Tracking updates appear here as the courier scans your parcel.</p>
          )}
        </div>
      )}
    </section>
  );
}
