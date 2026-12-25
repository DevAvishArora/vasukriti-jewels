'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Image from 'next/image';
import { Loader2, Mail, Package, Phone } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage, errorStatus } from '@/lib/api-error';
import { loaderFor } from '@/lib/image-loader';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import {
  ErrorState,
  Field,
  OrderStatusChip,
  PageHeader,
  PageSkeleton,
  Panel,
  PaymentStatusChip,
  formatDate,
  formatINR,
} from '@/components/admin/kit';
import { ShipmentPanel } from '@/components/admin/shipment-panel';
import type { AdminShipment } from '@/lib/shipping';

interface OrderItem {
  product: string;
  name: string;
  image: string;
  price: number;
  quantity: number;
  subtotal: number;
}

interface Order {
  _id: string;
  orderNumber: string;
  user: {
    fullName: string;
    email: string;
    phone: string;
  } | null;
  /** Set on an order placed without an account (guest checkout), kept once it is linked to one */
  guest?: { email: string; phone: string; name?: string };
  guestLinkedAt?: string;
  items: OrderItem[];
  shippingAddress: {
    fullName: string;
    phone: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    pincode: string;
  };
  paymentMethod: string;
  paymentStatus: string;
  orderStatus: string;
  subtotal: number;
  discount: number;
  shippingCharge: number;
  tax: number;
  totalAmount: number;
  trackingNumber?: string;
  courier?: string;
  estimatedDelivery?: string;
  /** The Shiprocket shipment, when the order is shipped through Shiprocket */
  shipment?: AdminShipment;
  statusHistory: Array<{
    status: string;
    timestamp: string;
    note?: string;
  }>;
  createdAt: string;
}

const STATUSES = [
  { value: 'pending', label: 'Pending' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'processing', label: 'Processing' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
];

function SummaryRow({ label, value, strong, tone }: Readonly<{ label: string; value: string; strong?: boolean; tone?: 'muted' }>) {
  return (
    <div className={`flex items-baseline justify-between gap-4 ${strong ? 'border-t border-[var(--adm-line)] pt-3 text-base font-bold' : 'text-sm'}`}>
      <dt className={tone === 'muted' ? 'text-ink-muted' : undefined}>{label}</dt>
      <dd className="adm-num">{value}</dd>
    </div>
  );
}

export default function OrderDetailsPage() {
  const params = useParams();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [updating, setUpdating] = useState(false);
  const [newStatus, setNewStatus] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [trackingErrors, setTrackingErrors] = useState<{ trackingNumber?: string; courier?: string }>({});
  const [trackingInfo, setTrackingInfo] = useState({
    trackingNumber: '',
    courier: '',
    estimatedDelivery: '',
  });

  const fetchOrder = useCallback(async () => {
    try {
      const response = await axiosInstance.get(`/orders/${params.id}`);
      setOrder(response.data.data.order);
      setNewStatus(response.data.data.order.orderStatus);
      setLoadError('');
    } catch (err) {
      setLoadError(errorMessage(err, 'The order could not be loaded'));
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    if (!params.id) return;
    void (async () => {
      await fetchOrder();
    })();
  }, [params.id, fetchOrder]);

  const handleStatusUpdate = async () => {
    if (!newStatus) return;
    setUpdating(true);
    try {
      await axiosInstance.put(`/orders/${params.id}/status`, {
        status: newStatus,
        note: statusNote,
      });
      await fetchOrder();
      setStatusNote('');
      toast.success(`Order marked ${newStatus}`);
    } catch (err) {
      // 400: the move is not allowed (for example from cancelled); 409: someone else changed the
      // order first. Both carry a message for the admin; on 409 the order is reloaded.
      toast.error(errorMessage(err, 'Failed to update order status'), { duration: 8000 });
      if (errorStatus(err) === 409) await fetchOrder();
    } finally {
      setUpdating(false);
    }
  };

  /** Emails the guest a new private link to the order (the link itself never reaches this page). */
  const [resendingLink, setResendingLink] = useState(false);
  const resendGuestLink = async () => {
    setResendingLink(true);
    try {
      await axiosInstance.post(`/orders/${params.id}/guest-link`);
      toast.success('The order link was emailed to the customer');
    } catch (err) {
      toast.error(errorMessage(err, 'The link could not be sent'), { duration: 8000 });
    } finally {
      setResendingLink(false);
    }
  };

  const handleAddTracking = async () => {
    const found: { trackingNumber?: string; courier?: string } = {};
    if (!trackingInfo.trackingNumber.trim()) found.trackingNumber = 'Enter the tracking number.';
    if (!trackingInfo.courier.trim()) found.courier = 'Enter the courier.';
    setTrackingErrors(found);
    if (Object.keys(found).length > 0) {
      toast.error('Fill in the tracking number and courier');
      return;
    }
    setUpdating(true);
    try {
      await axiosInstance.put(`/orders/${params.id}/tracking`, trackingInfo);
      await fetchOrder();
      setTrackingInfo({ trackingNumber: '', courier: '', estimatedDelivery: '' });
      toast.success('Tracking added and order marked shipped');
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to add tracking information'));
    } finally {
      setUpdating(false);
    }
  };

  if (loading) return <PageSkeleton label="Loading the order" />;

  if (!order) {
    return (
      <div>
        <PageHeader title="Order" back={{ href: '/admin/orders', label: 'Orders' }} />
        <Panel>
          <ErrorState
            title="This order could not be shown"
            message={loadError || 'Order not found'}
            onRetry={() => {
              setLoading(true);
              fetchOrder();
            }}
          />
        </Panel>
      </div>
    );
  }

  const address = order.shippingAddress;
  const customerName = order.user?.fullName || address?.fullName || 'Guest';

  return (
    <div>
      <PageHeader
        title={`Order #${order.orderNumber}`}
        description={`Placed ${formatDate(order.createdAt, true)}`}
        back={{ href: '/admin/orders', label: 'Orders' }}
        actions={
          <dl className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <div className="flex items-center gap-2">
              <dt className="text-ink-muted">Order</dt>
              <dd>
                <OrderStatusChip status={order.orderStatus} />
              </dd>
            </div>
            <div className="flex items-center gap-2">
              <dt className="text-ink-muted">Payment</dt>
              <dd>
                <PaymentStatusChip status={order.paymentStatus} />
              </dd>
            </div>
          </dl>
        }
      />

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="grid min-w-0 content-start gap-5 lg:col-span-2">
          <Panel title="Items" flush>
            <ul>
              {order.items.map((item, index) => (
                <li key={`${item.product}-${index}`} className="adm-card-row flex items-center gap-3">
                  {item.image ? (
                    <Image src={item.image} loader={loaderFor(item.image)} alt="" width={56} height={56} className="adm-thumb h-14 w-14" />
                  ) : (
                    <span className="adm-thumb adm-thumb-empty h-14 w-14">
                      <Package className="h-5 w-5" aria-hidden="true" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{item.name}</p>
                    <p className="text-sm text-ink-muted">
                      <span className="adm-num">{item.quantity}</span> × <span className="adm-num">{formatINR(item.price)}</span>
                    </p>
                  </div>
                  <span className="adm-num font-bold">{formatINR(item.subtotal)}</span>
                </li>
              ))}
            </ul>
            <dl className="grid gap-2 border-t border-[var(--adm-line)] px-4 py-4 sm:px-5">
              <SummaryRow label="Subtotal" value={formatINR(order.subtotal)} />
              <SummaryRow label="Shipping" value={order.shippingCharge > 0 ? formatINR(order.shippingCharge) : 'Free'} />
              {order.discount > 0 && <SummaryRow label="Discount" value={`−${formatINR(order.discount)}`} />}
              <SummaryRow label="Total" value={formatINR(order.totalAmount)} strong />
              <p className="text-xs text-ink-muted">
                {order.tax > 0 ? `Includes ${formatINR(order.tax, true)} GST` : 'Prices include GST'}
              </p>
            </dl>
          </Panel>

          <Panel title="Timeline">
            {order.statusHistory.length === 0 ? (
              <p className="adm-help">No status changes yet.</p>
            ) : (
              <ol className="grid gap-0">
                {order.statusHistory.map((history, index) => (
                  <li key={`${history.status}-${history.timestamp}-${index}`} className="relative grid grid-cols-[14px_1fr] gap-3 pb-5 last:pb-0">
                    <span className="relative flex justify-center" aria-hidden="true">
                      <span className="mt-1.5 h-2 w-2 rotate-45 bg-gilt-500 ring-2 ring-paper" />
                      {index !== order.statusHistory.length - 1 && <span className="absolute top-4 bottom-[-1.25rem] w-px bg-[var(--adm-line)]" />}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <OrderStatusChip status={history.status} />
                        <span className="text-sm text-ink-muted">{formatDate(history.timestamp, true)}</span>
                      </div>
                      {history.note && <p className="mt-1 text-sm">{history.note}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>

        <div className="grid min-w-0 content-start gap-5">
          <Panel title="Update status">
            <div className="grid gap-4">
              <Field label="Order Status" htmlFor="order-status">
                <Select value={newStatus} onValueChange={setNewStatus}>
                  <SelectTrigger id="order-status" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUSES.map((status) => (
                      <SelectItem key={status.value} value={status.value}>
                        {status.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Note (Optional)" htmlFor="order-note" help="Kept in the timeline.">
                <Textarea
                  id="order-note"
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                  placeholder="Add a note about this status change..."
                  rows={3}
                />
              </Field>
              <Button onClick={handleStatusUpdate} disabled={updating || newStatus === order.orderStatus} className="w-full">
                {updating && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                Update Status
              </Button>
              {newStatus === 'cancelled' && order.orderStatus !== 'cancelled' && (
                <p className="adm-help">Cancelling puts the items back into stock.</p>
              )}
            </div>
          </Panel>

          <ShipmentPanel
            order={order}
            onOrder={(next) => {
              // Only what shipping changes: the shipping answers do not carry the customer's details
              const { shipment, orderStatus, statusHistory, trackingNumber, courier, estimatedDelivery } = next as Partial<Order>;
              setOrder((current) =>
                current ? { ...current, shipment, orderStatus: orderStatus ?? current.orderStatus, statusHistory: statusHistory ?? current.statusHistory, trackingNumber, courier, estimatedDelivery } : current
              );
              setNewStatus(next.orderStatus);
            }}
          />

          {order.orderStatus === 'processing' && !(order.shipment && order.shipment.status !== 'cancelled') && (
            <Panel title="Add tracking" description="Adding tracking marks the order shipped.">
              <div className="grid gap-4">
                <Field label="Tracking Number" htmlFor="tracking-number" error={trackingErrors.trackingNumber}>
                  <Input
                    id="tracking-number"
                    value={trackingInfo.trackingNumber}
                    onChange={(e) => {
                      setTrackingInfo({ ...trackingInfo, trackingNumber: e.target.value });
                      setTrackingErrors((prev) => ({ ...prev, trackingNumber: undefined }));
                    }}
                    placeholder="Enter tracking number"
                    aria-invalid={trackingErrors.trackingNumber ? true : undefined}
                  />
                </Field>
                <Field label="Courier" htmlFor="tracking-courier" error={trackingErrors.courier}>
                  <Input
                    id="tracking-courier"
                    value={trackingInfo.courier}
                    onChange={(e) => {
                      setTrackingInfo({ ...trackingInfo, courier: e.target.value });
                      setTrackingErrors((prev) => ({ ...prev, courier: undefined }));
                    }}
                    placeholder="e.g. India Post, DTDC"
                    aria-invalid={trackingErrors.courier ? true : undefined}
                  />
                </Field>
                <Field label="Estimated Delivery" htmlFor="tracking-eta">
                  <Input
                    id="tracking-eta"
                    type="date"
                    value={trackingInfo.estimatedDelivery}
                    onChange={(e) => setTrackingInfo({ ...trackingInfo, estimatedDelivery: e.target.value })}
                  />
                </Field>
                <Button onClick={handleAddTracking} disabled={updating} className="w-full whitespace-normal">
                  Add Tracking & Mark as Shipped
                </Button>
              </div>
            </Panel>
          )}

          {order.trackingNumber && !(order.shipment && order.shipment.status !== 'cancelled') && (
            <Panel title="Tracking">
              <dl className="grid gap-2 text-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-muted">Tracking number</dt>
                  <dd className="font-bold break-all">{order.trackingNumber}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-muted">Courier</dt>
                  <dd className="font-bold">{order.courier}</dd>
                </div>
                {order.estimatedDelivery && (
                  <div className="flex justify-between gap-4">
                    <dt className="text-ink-muted">Estimated delivery</dt>
                    <dd className="font-bold">{formatDate(order.estimatedDelivery)}</dd>
                  </div>
                )}
              </dl>
            </Panel>
          )}

          <Panel title="Customer">
            <div className="grid gap-2 text-sm">
              <p className="font-bold">{customerName}</p>
              {order.user?.email && (
                <a href={`mailto:${order.user.email}`} className="flex items-center gap-2 break-all text-jade-800 hover:underline">
                  <Mail className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                  {order.user.email}
                </a>
              )}
              {order.user?.phone && (
                <a href={`tel:${order.user.phone}`} className="flex items-center gap-2 text-jade-800 hover:underline">
                  <Phone className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                  {order.user.phone}
                </a>
              )}
              {order.guest && (
                <>
                  <p className="adm-help" data-testid="guest-order-note">
                    {order.user
                      ? 'Placed as a guest, then joined the account above when its email was confirmed.'
                      : 'Guest: ordered without an account. They follow the order with a private link sent to their email.'}
                  </p>
                  {!order.user && (
                    <>
                      <a href={`mailto:${order.guest.email}`} className="flex items-center gap-2 break-all text-jade-800 hover:underline">
                        <Mail className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                        {order.guest.email}
                      </a>
                      <a href={`tel:${order.guest.phone}`} className="flex items-center gap-2 text-jade-800 hover:underline">
                        <Phone className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                        {order.guest.phone}
                      </a>
                    </>
                  )}
                  <Button type="button" variant="outline" size="sm" onClick={resendGuestLink} disabled={resendingLink} className="mt-1 w-fit">
                    {resendingLink && <Loader2 className="animate-spin" aria-hidden="true" />}
                    Email the order link again
                  </Button>
                </>
              )}
              {!order.user && !order.guest && <p className="adm-help">The customer&apos;s account no longer exists.</p>}
            </div>
          </Panel>

          <Panel title="Shipping address">
            {address ? (
              <address className="grid gap-0.5 text-sm not-italic">
                <span className="font-bold">{address.fullName}</span>
                <span>{address.addressLine1}</span>
                {address.addressLine2 && <span>{address.addressLine2}</span>}
                <span>
                  {address.city}, {address.state} {address.pincode}
                </span>
                {address.phone && (
                  <a href={`tel:${address.phone}`} className="mt-2 flex items-center gap-2 text-jade-800 hover:underline">
                    <Phone className="h-4 w-4" aria-hidden="true" />
                    {address.phone}
                  </a>
                )}
              </address>
            ) : (
              <p className="adm-help">No address on this order.</p>
            )}
          </Panel>

          <Panel title="Payment">
            <dl className="grid gap-2 text-sm">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-ink-muted">Method</dt>
                <dd className="font-bold">{order.paymentMethod === 'cod' ? 'Cash on delivery' : order.paymentMethod === 'razorpay' ? 'Online (Razorpay)' : order.paymentMethod}</dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-ink-muted">Status</dt>
                <dd>
                  <PaymentStatusChip status={order.paymentStatus} />
                </dd>
              </div>
            </dl>
          </Panel>
        </div>
      </div>
    </div>
  );
}
