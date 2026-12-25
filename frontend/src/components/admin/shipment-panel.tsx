'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ExternalLink, FileText, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/admin/confirm';
import { Panel, SkeletonLines, StatusChip, formatDate, formatINR, humanise, type Tone } from '@/components/admin/kit';
import { BEFORE_PICKUP, STEP_LABEL, type AdminShipment, type CourierOption } from '@/lib/shipping';

/** The order fields the panel reads. */
export interface ShipmentOrder {
  _id: string;
  orderStatus: string;
  paymentMethod: string;
  paymentStatus: string;
  trackingNumber?: string;
  shipment?: AdminShipment;
}

interface ShippingStatus {
  configured: boolean;
  webhookConfigured: boolean;
  autoCreate: boolean;
}

const STAGE_TONE: Record<string, Tone> = {
  created: 'neutral',
  booked: 'info',
  pickup_problem: 'warning',
  cancel_requested: 'warning',
  picked_up: 'progress',
  in_transit: 'progress',
  out_for_delivery: 'progress',
  undelivered: 'warning',
  delivered: 'success',
  rto: 'warning',
  rto_delivered: 'warning',
  lost: 'danger',
  problem: 'danger',
  cancelled: 'danger',
};

const STEP_NAME: Record<string, string> = {
  create: 'creating the Shiprocket order',
  awb: 'booking the courier',
  pickup: 'booking the pickup',
  label: 'making the label',
  manifest: 'making the manifest',
  cancel: 'cancelling the shipment',
};

/** The order a failed request still sent back (the shop answers { message, data: { order } }). */
const orderFromError = (error: unknown): ShipmentOrder | null => {
  const data = (error as { response?: { data?: { data?: { order?: ShipmentOrder } } } })?.response?.data?.data;
  return data?.order ?? null;
};

/**
 * Shipping the order through Shiprocket (backend utils/shipments.js): create the shipment, pick a
 * courier (price and delivery estimate; the recommended or cheapest is chosen first), then the
 * courier, pickup, label and manifest are booked in one go. A step that fails stops with its
 * reason and a Resume button that carries on from there. Afterwards: AWB, courier, label and
 * manifest links, the tracking timeline, Refresh tracking and Cancel shipment (before pickup).
 * Without Shiprocket set up it says so, and the manual tracking form stays the way to ship.
 */
export function ShipmentPanel({ order, onOrder }: Readonly<{ order: ShipmentOrder; onOrder: (order: ShipmentOrder) => void }>) {
  const confirm = useConfirm();
  const [status, setStatus] = useState<ShippingStatus | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [couriers, setCouriers] = useState<CourierOption[] | null>(null);
  const [couriersError, setCouriersError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);

  const shipment = order.shipment;
  const active = shipment && shipment.status !== 'cancelled' ? shipment : null;

  useEffect(() => {
    let alive = true;
    axiosInstance
      .get('/shipping/status')
      .then((res) => alive && setStatus(res.data.data as ShippingStatus))
      .catch(() => alive && setStatusError(true));
    return () => {
      alive = false;
    };
  }, []);

  const loadCouriers = useCallback(async () => {
    setCouriersError(null);
    try {
      const res = await axiosInstance.get(`/shipping/orders/${order._id}/couriers`);
      setCouriers(res.data.data.couriers);
      setChosen(res.data.data.defaultCourierId);
    } catch (error) {
      setCouriersError(errorMessage(error, 'The couriers could not be loaded'));
    }
  }, [order._id]);

  // A shipment waiting for its courier (after a reload, or a failed booking): list the couriers
  const waitingForCourier = active?.step === 'created';
  useEffect(() => {
    if (!waitingForCourier || !status?.configured || couriers !== null || couriersError) return;
    let alive = true;
    axiosInstance
      .get(`/shipping/orders/${order._id}/couriers`)
      .then((res) => {
        if (!alive) return;
        setCouriers(res.data.data.couriers);
        setChosen(res.data.data.defaultCourierId);
      })
      .catch((error) => alive && setCouriersError(errorMessage(error, 'The couriers could not be loaded')));
    return () => {
      alive = false;
    };
  }, [waitingForCourier, status?.configured, couriers, couriersError, order._id]);

  const run = async (label: string, request: () => Promise<{ data: { data: Record<string, unknown>; message?: string } }>, success?: string) => {
    setBusy(label);
    try {
      const res = await request();
      const data = res.data.data;
      if (data.order) onOrder(data.order as ShipmentOrder);
      if (Array.isArray(data.couriers)) {
        setCouriers(data.couriers as CourierOption[]);
        setChosen((data.defaultCourierId as number) ?? null);
      }
      if (typeof data.couriersError === 'string') setCouriersError(data.couriersError);
      const message = success ?? res.data.message;
      if (message) toast.success(message);
    } catch (error) {
      const latest = orderFromError(error);
      if (latest) onOrder(latest);
      toast.error(errorMessage(error, 'Shiprocket did not answer'), { duration: 10000 });
    } finally {
      setBusy(null);
    }
  };

  const create = () =>
    run('create', () => axiosInstance.post(`/shipping/orders/${order._id}/shipment`, {}), 'Shipment created in Shiprocket: choose a courier');
  const book = () =>
    run(
      'book',
      () => axiosInstance.post(`/shipping/orders/${order._id}/shipment/continue`, chosen ? { courierId: chosen } : {}),
      'Courier and pickup booked'
    );
  const resume = () => run('book', () => axiosInstance.post(`/shipping/orders/${order._id}/shipment/continue`, {}), 'Shipment resumed');
  const refresh = () => run('refresh', () => axiosInstance.post(`/shipping/orders/${order._id}/shipment/refresh`, {}));
  const cancel = async () => {
    const ok = await confirm({
      title: 'Cancel this shipment?',
      description: 'Shiprocket cancels the courier booking and credits its charge back to your wallet. The order stays open: you can create a new shipment.',
      confirmLabel: 'Cancel shipment',
      cancelLabel: 'Keep shipment',
      tone: 'danger',
    });
    if (!ok) return;
    setCouriers(null);
    await run('cancel', () => axiosInstance.post(`/shipping/orders/${order._id}/shipment/cancel`, {}));
  };

  if (!status) {
    return (
      <Panel title="Shiprocket">
        {statusError ? <p className="adm-help">Whether Shiprocket is set up could not be read. Reload the page.</p> : <SkeletonLines lines={2} label="Loading shipping" />}
      </Panel>
    );
  }

  if (!status.configured && !active) {
    return (
      <Panel title="Shiprocket">
        <p className="adm-help" data-testid="shipment-not-configured">
          Automatic shipping is not set up yet, so ship this order by hand and add its tracking below. To book couriers and track
          parcels here, set up Shiprocket (see backend/docs/SHIPROCKET.md).
        </p>
      </Panel>
    );
  }

  const unpaidOnline = order.paymentMethod === 'razorpay' && order.paymentStatus !== 'completed';
  const shippedByHand = !active && Boolean(order.trackingNumber);
  const working = busy !== null;

  if (!active) {
    if (['cancelled', 'delivered'].includes(order.orderStatus) || shippedByHand) {
      if (!shipment) return null;
    }
    return (
      <Panel title="Shiprocket" id="shipment">
        <div className="grid gap-3" data-testid="shipment-panel">
          {shipment?.status === 'cancelled' && <p className="adm-help">The previous shipment was cancelled{shipment.cancelledAt ? ` on ${formatDate(shipment.cancelledAt, true)}` : ''}.</p>}
          {unpaidOnline ? (
            <p className="adm-help">This order is paid online and its payment is not confirmed yet. It can be shipped once it is paid.</p>
          ) : ['cancelled', 'delivered'].includes(order.orderStatus) || shippedByHand ? null : (
            <>
              <p className="adm-help">Book a courier for this order through Shiprocket. You choose the courier on the next step.</p>
              <Button onClick={create} disabled={working} className="w-full" data-testid="shipment-create">
                {busy === 'create' && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                {shipment ? 'Create a new shipment' : 'Create shipment'}
              </Button>
            </>
          )}
        </div>
      </Panel>
    );
  }

  const stageLabel = active.awb ? humanise(active.status) : STEP_LABEL[active.step];
  const canCancel = BEFORE_PICKUP.has(active.status) && !['cancelled', 'delivered'].includes(order.orderStatus);

  return (
    <Panel
      title="Shiprocket"
      id="shipment"
      actions={<StatusChip tone={STAGE_TONE[active.status] ?? 'neutral'}>{active.statusLabel && active.awb ? active.statusLabel : stageLabel}</StatusChip>}
    >
      <div className="grid gap-4" data-testid="shipment-panel">
        {active.attention && (
          <p className="flex items-start gap-2 border border-[var(--adm-line)] bg-[var(--adm-sunken)] p-3 text-sm" role="status" data-testid="shipment-attention">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--adm-gilt-ink)]" aria-hidden="true" />
            {active.attention}
          </p>
        )}

        {active.lastError && (
          <div className="grid gap-2 border border-[var(--adm-ruby)] p-3 text-sm" role="alert" data-testid="shipment-error">
            <p>
              <span className="font-bold">Stopped while {STEP_NAME[active.lastError.step] ?? active.lastError.step}.</span> {active.lastError.message}
            </p>
            {active.step !== 'created' && (
              <Button onClick={resume} disabled={working} variant="outline" size="sm" className="w-fit" data-testid="shipment-resume">
                {busy === 'book' && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                Resume
              </Button>
            )}
          </div>
        )}

        {active.step === 'created' && (
          <fieldset className="grid gap-2" data-testid="shipment-couriers">
            <legend className="mb-1 text-sm font-bold">Choose a courier</legend>
            {couriersError && (
              <div className="grid gap-2 text-sm">
                <p className="text-[var(--adm-ruby)]">{couriersError}</p>
                <Button variant="outline" size="sm" className="w-fit" onClick={() => void loadCouriers()}>
                  Try again
                </Button>
              </div>
            )}
            {!couriers && !couriersError && <SkeletonLines lines={3} label="Loading couriers" />}
            {couriers?.map((courier) => (
              <label
                key={courier.id}
                className={`flex cursor-pointer items-start gap-3 border p-3 text-sm ${chosen === courier.id ? 'border-[var(--adm-jade)]' : 'border-[var(--adm-line)]'}`}
              >
                <input type="radio" name={`courier-${order._id}`} value={courier.id} checked={chosen === courier.id} onChange={() => setChosen(courier.id)} className="mt-1" />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{courier.name}</span>
                  <span className="adm-help block">
                    {courier.etaDays ? `About ${courier.etaDays} day${courier.etaDays === 1 ? '' : 's'}` : 'No estimate'}
                    {courier.etd ? ` (by ${courier.etd})` : ''}
                    {order.paymentMethod === 'cod' && !courier.cod ? ' · no cash on delivery' : ''}
                  </span>
                </span>
                <span className="adm-num font-bold">{courier.rate === null ? '—' : formatINR(courier.rate, true)}</span>
              </label>
            ))}
            {couriers && (
              <Button onClick={book} disabled={working || !chosen} className="mt-1 w-full whitespace-normal" data-testid="shipment-book">
                {busy === 'book' && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                Book courier, pickup and label
              </Button>
            )}
            <p className="adm-help">Booking charges the courier&apos;s price to your Shiprocket wallet.</p>
          </fieldset>
        )}

        {active.step === 'creating' && !active.lastError && <p className="adm-help">{STEP_LABEL.creating}…</p>}

        {active.awb && (
          <dl className="grid gap-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-ink-muted">Courier</dt>
              <dd className="font-bold" data-testid="shipment-courier">{active.courierName || '—'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-muted">AWB</dt>
              <dd className="font-bold break-all" data-testid="shipment-awb">{active.awb}</dd>
            </div>
            {active.pickupScheduledAt && (
              <div className="flex justify-between gap-4">
                <dt className="text-ink-muted">Pickup</dt>
                <dd>{formatDate(active.pickupScheduledAt, true)}</dd>
              </div>
            )}
            {active.etd && (
              <div className="flex justify-between gap-4">
                <dt className="text-ink-muted">Expected delivery</dt>
                <dd>{formatDate(active.etd)}</dd>
              </div>
            )}
            {active.step !== 'done' && !active.lastError && (
              <div className="flex justify-between gap-4">
                <dt className="text-ink-muted">Progress</dt>
                <dd>{STEP_LABEL[active.step]}</dd>
              </div>
            )}
          </dl>
        )}

        {(active.labelUrl || active.manifestUrl || active.trackUrl) && (
          <div className="flex flex-wrap gap-2">
            {active.labelUrl && (
              <Button asChild variant="outline" size="sm">
                <a href={active.labelUrl} target="_blank" rel="noopener noreferrer" data-testid="shipment-label">
                  <FileText aria-hidden="true" />
                  Label (PDF)
                </a>
              </Button>
            )}
            {active.manifestUrl && (
              <Button asChild variant="outline" size="sm">
                <a href={active.manifestUrl} target="_blank" rel="noopener noreferrer" data-testid="shipment-manifest">
                  <FileText aria-hidden="true" />
                  Manifest (PDF)
                </a>
              </Button>
            )}
            {active.trackUrl && (
              <Button asChild variant="outline" size="sm">
                <a href={active.trackUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink aria-hidden="true" />
                  Tracking page
                </a>
              </Button>
            )}
          </div>
        )}

        {active.awb && (
          <div className="grid gap-1">
            <p className="text-sm font-bold">Tracking</p>
            {active.timeline.length === 0 ? (
              <p className="adm-help">No scans yet.</p>
            ) : (
              <ol className="grid gap-2" data-testid="shipment-timeline">
                {[...active.timeline].reverse().map((event, index) => (
                  <li key={`${event.at}-${index}`} className="text-sm">
                    <span className="font-bold">{event.label}</span>
                    {event.location && <span className="text-ink-muted"> · {event.location}</span>}
                    <span className="block text-ink-muted">
                      {formatDate(event.at, true)}
                      {event.activity && event.activity !== event.label ? ` · ${event.activity}` : ''}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {active.awb && (
            <Button variant="outline" size="sm" onClick={refresh} disabled={working} data-testid="shipment-refresh">
              {busy === 'refresh' ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
              Refresh tracking
            </Button>
          )}
          {canCancel && (
            <Button variant="outline" size="sm" onClick={cancel} disabled={working} data-testid="shipment-cancel">
              {busy === 'cancel' && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
              Cancel shipment
            </Button>
          )}
        </div>
        {!status.configured && <p className="adm-help">Shiprocket is no longer set up on the server, so this shipment cannot be changed here.</p>}
      </div>
    </Panel>
  );
}
