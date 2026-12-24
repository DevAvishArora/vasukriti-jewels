'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Image from 'next/image';
import { Loader2, Mail, Package, Phone, ShoppingBag } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { useAuthStore } from '@/store/auth-store';
import { errorMessage } from '@/lib/api-error';
import { loaderFor } from '@/lib/image-loader';
import { Button } from '@/components/ui/button';
import {
  ActiveChip,
  ErrorState,
  OrderStatusChip,
  PageHeader,
  PageSkeleton,
  Panel,
  PaymentStatusChip,
  StatusChip,
  formatDate,
  formatINR,
} from '@/components/admin/kit';
import { DataTable, type Column } from '@/components/admin/data-table';
import { useConfirm } from '@/components/admin/confirm';

interface RecentOrder {
  _id: string;
  orderNumber: string;
  totalAmount: number;
  orderStatus: string;
  paymentStatus: string;
  createdAt: string;
}

interface Customer {
  _id: string;
  fullName: string;
  email: string;
  phone?: string;
  avatar?: string;
  isActive: boolean;
  isVerified: boolean;
  createdAt: string;
  addresses: Array<{
    label: string;
    fullName: string;
    phone: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    pincode: string;
    isDefault: boolean;
  }>;
  wishlist: Array<{
    _id: string;
    name: string;
    price: number;
    images: Array<{ url: string; alt: string }>;
  }>;
  stats: {
    totalOrders: number;
    totalSpent: number;
    completedOrders: number;
    cancelledOrders: number;
    averageOrderValue: number;
  };
  lastOrderDate: string | null;
  recentOrders: RecentOrder[];
}

export default function CustomerDetailPage() {
  const router = useRouter();
  const params = useParams();
  const confirm = useConfirm();
  const customerId = params.id as string;

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [updating, setUpdating] = useState(false);
  // Enabling or disabling a customer's account is admin-only in the API (staff get 403)
  const isAdmin = useAuthStore((state) => state.user?.role === 'admin');

  const fetchCustomer = useCallback(async () => {
    try {
      const response = await axiosInstance.get(`/customers/${customerId}`);
      setCustomer(response.data.data.customer);
      setLoadError('');
    } catch (err) {
      setLoadError(errorMessage(err, 'The customer could not be loaded'));
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    void (async () => {
      await fetchCustomer();
    })();
  }, [fetchCustomer]);

  const toggleCustomerStatus = async () => {
    if (!customer) return;
    if (customer.isActive) {
      const ok = await confirm({
        title: `Deactivate ${customer.fullName}?`,
        description: 'They will not be able to sign in or place orders until the account is activated again.',
        confirmLabel: 'Deactivate account',
        tone: 'danger',
      });
      if (!ok) return;
    }
    try {
      setUpdating(true);
      await axiosInstance.put(`/customers/${customerId}/status`, { isActive: !customer.isActive });
      toast.success(customer.isActive ? 'Account deactivated' : 'Account activated');
      await fetchCustomer();
    } catch (err) {
      toast.error(errorMessage(err, 'The customer status could not be changed'));
    } finally {
      setUpdating(false);
    }
  };

  if (loading) return <PageSkeleton label="Loading the customer" />;

  if (!customer) {
    return (
      <div>
        <PageHeader title="Customer" back={{ href: '/admin/customers', label: 'Customers' }} />
        <Panel>
          <ErrorState
            title="This customer could not be shown"
            message={loadError || 'Customer not found'}
            onRetry={() => {
              setLoading(true);
              fetchCustomer();
            }}
          />
        </Panel>
      </div>
    );
  }

  const orderColumns: Column<RecentOrder>[] = [
    {
      key: 'order',
      header: 'Order',
      primary: true,
      cell: (order) => <span className="font-bold text-jade-800">{order.orderNumber}</span>,
    },
    { key: 'date', header: 'Placed', cell: (order) => <span className="adm-nowrap">{formatDate(order.createdAt)}</span> },
    { key: 'amount', header: 'Total', align: 'right', cell: (order) => formatINR(order.totalAmount) },
    { key: 'status', header: 'Status', cell: (order) => <OrderStatusChip status={order.orderStatus} /> },
    { key: 'payment', header: 'Payment', cell: (order) => <PaymentStatusChip status={order.paymentStatus} /> },
  ];

  return (
    <div>
      <PageHeader
        title={customer.fullName}
        description={`Customer since ${formatDate(customer.createdAt)}`}
        back={{ href: '/admin/customers', label: 'Customers' }}
        actions={
          <>
            <span className="flex items-center gap-2">
              <ActiveChip active={customer.isActive} />
              {customer.isVerified ? <StatusChip tone="info">Verified</StatusChip> : <StatusChip tone="warning">Unverified</StatusChip>}
            </span>
            {isAdmin && (
              <Button onClick={toggleCustomerStatus} disabled={updating} variant={customer.isActive ? 'outline' : 'default'} className={customer.isActive ? 'text-ruby hover:text-ruby' : undefined}>
                {updating && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                {customer.isActive ? 'Deactivate' : 'Activate'}
              </Button>
            )}
          </>
        }
      />

      <section className="adm-panel mb-5" aria-label="Order summary">
        <div className="adm-kpis">
          <div className="adm-kpi">
            <p className="adm-kpi-label">Orders</p>
            <p className="adm-kpi-value">{customer.stats.totalOrders}</p>
            <p className="adm-kpi-note">
              {customer.stats.completedOrders} completed
              {customer.stats.cancelledOrders > 0 && `, ${customer.stats.cancelledOrders} cancelled`}
            </p>
          </div>
          <div className="adm-kpi">
            <p className="adm-kpi-label">Spent</p>
            <p className="adm-kpi-value">{formatINR(customer.stats.totalSpent)}</p>
            <p className="adm-kpi-note">&nbsp;</p>
          </div>
          <div className="adm-kpi">
            <p className="adm-kpi-label">Average order</p>
            <p className="adm-kpi-value">{formatINR(customer.stats.averageOrderValue)}</p>
            <p className="adm-kpi-note">&nbsp;</p>
          </div>
          <div className="adm-kpi">
            <p className="adm-kpi-label">Last order</p>
            <p className="adm-kpi-value text-lg lg:text-xl">{customer.lastOrderDate ? formatDate(customer.lastOrderDate) : 'None yet'}</p>
            <p className="adm-kpi-note">&nbsp;</p>
          </div>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="grid min-w-0 content-start gap-5 lg:col-span-2">
          <Panel title="Recent orders" flush>
            <DataTable
              label={`Recent orders of ${customer.fullName}`}
              columns={orderColumns}
              rows={customer.recentOrders ?? []}
              rowKey={(order) => order._id}
              onRowClick={(order) => router.push(`/admin/orders/${order._id}`)}
              empty={{ icon: <ShoppingBag />, title: 'No orders yet', description: 'Orders this customer places will be listed here.' }}
            />
          </Panel>

          {customer.wishlist && customer.wishlist.length > 0 && (
            <Panel title={`Wishlist (${customer.wishlist.length})`} flush>
              <ul>
                {customer.wishlist.slice(0, 5).map((product) => (
                  <li key={product._id} className="adm-card-row flex items-center gap-3">
                    {product.images?.[0]?.url ? (
                      <Image src={product.images[0].url} loader={loaderFor(product.images[0].url)} alt="" width={44} height={44} className="adm-thumb" />
                    ) : (
                      <span className="adm-thumb adm-thumb-empty">
                        <Package className="h-5 w-5" aria-hidden="true" />
                      </span>
                    )}
                    <p className="min-w-0 flex-1 truncate text-sm font-bold">{product.name}</p>
                    <span className="adm-num text-sm">{formatINR(product.price)}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>

        <div className="grid min-w-0 content-start gap-5">
          <Panel title="Contact">
            <div className="grid gap-2 text-sm">
              <a href={`mailto:${customer.email}`} className="flex items-center gap-2 break-all text-jade-800 hover:underline">
                <Mail className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                {customer.email}
              </a>
              {customer.phone ? (
                <a href={`tel:${customer.phone}`} className="flex items-center gap-2 text-jade-800 hover:underline">
                  <Phone className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                  {customer.phone}
                </a>
              ) : (
                <p className="adm-help">No phone number saved.</p>
              )}
            </div>
          </Panel>

          <Panel title="Addresses">
            {customer.addresses && customer.addresses.length > 0 ? (
              <ul className="grid gap-3">
                {customer.addresses.map((address, index) => (
                  <li key={`${address.label}-${index}`} className="border border-[var(--adm-line)] p-3">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold">{address.label || 'Address'}</span>
                      {address.isDefault && <StatusChip tone="neutral">Default</StatusChip>}
                    </div>
                    <address className="grid gap-0.5 text-sm not-italic">
                      <span>{address.fullName}</span>
                      <span>{address.phone}</span>
                      <span className="text-ink-muted">
                        {address.addressLine1}
                        {address.addressLine2 && `, ${address.addressLine2}`}
                      </span>
                      <span className="text-ink-muted">
                        {address.city}, {address.state} {address.pincode}
                      </span>
                    </address>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="adm-help">No saved addresses.</p>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
