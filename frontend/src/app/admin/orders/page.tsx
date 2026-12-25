'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight, ShoppingCart } from 'lucide-react';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  FilterBar,
  OrderStatusChip,
  PageHeader,
  Pagination,
  PaymentStatusChip,
  SearchField,
  formatDate,
  formatINR,
} from '@/components/admin/kit';
import { DataTable, type Column } from '@/components/admin/data-table';
import { SyncShipmentsButton } from '@/components/admin/sync-shipments-button';

interface Order {
  _id: string;
  orderNumber: string;
  user?: {
    fullName: string;
    email: string;
  } | null;
  /** Set on an order placed without an account (guest checkout) */
  guest?: { email: string; phone: string; name?: string };
  shippingAddress?: { fullName?: string };
  totalAmount: number;
  orderStatus: string;
  paymentStatus: string;
  paymentMethod?: string;
  createdAt: string;
  items: Array<{
    name: string;
    quantity: number;
  }>;
}

const PAGE_SIZE = 20;

export default function OrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, pages: 0 });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setError('');
        const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
        if (statusFilter !== 'all') params.append('status', statusFilter);
        if (paymentFilter !== 'all') params.append('paymentStatus', paymentFilter);
        if (searchQuery.trim()) params.append('search', searchQuery.trim());
        const response = await axiosInstance.get(`/orders?${params.toString()}`);
        if (!active) return;
        setOrders(response.data.data.orders ?? []);
        setPagination(response.data.data.pagination ?? { total: 0, pages: 0 });
      } catch (err) {
        if (active) setError(errorMessage(err, 'Orders could not be loaded'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // The search runs on Search or Enter, not on every key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, paymentFilter, page, reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);
  const handleSearch = () => {
    setPage(1);
    reload();
  };

  const filtered = Boolean(searchQuery.trim()) || statusFilter !== 'all' || paymentFilter !== 'all';

  const columns: Column<Order>[] = [
    {
      key: 'order',
      header: 'Order',
      primary: true,
      cell: (order) => (
        <div className="min-w-0">
          <Link href={`/admin/orders/${order._id}`} className="font-bold text-jade-800 hover:underline" onClick={(e) => e.stopPropagation()}>
            {order.orderNumber}
          </Link>
          <p className="text-xs text-ink-muted md:hidden">{formatDate(order.createdAt)}</p>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Customer',
      cell: (order) => (
        <div className="min-w-0 max-w-[240px]">
          <p className="truncate">
            {order.user?.fullName || order.shippingAddress?.fullName || 'Guest'}
            {order.guest && !order.user && (
              <span className="ml-2 border border-[var(--adm-line)] px-1.5 py-0.5 align-middle text-[0.7rem] font-bold uppercase tracking-wide text-ink-muted">Guest</span>
            )}
          </p>
          {(order.user?.email || order.guest?.email) && (
            <p className="truncate text-xs text-ink-muted">{order.user?.email || order.guest?.email}</p>
          )}
        </div>
      ),
    },
    { key: 'date', header: 'Placed', hideOnMobile: true, cell: (order) => <span className="adm-nowrap">{formatDate(order.createdAt)}</span> },
    {
      key: 'items',
      header: 'Items',
      align: 'right',
      hideOnMobile: true,
      cell: (order) => order.items?.reduce((sum, item) => sum + (item.quantity || 0), 0) ?? 0,
    },
    { key: 'total', header: 'Total', align: 'right', cell: (order) => <span className="font-bold">{formatINR(order.totalAmount)}</span> },
    { key: 'orderStatus', header: 'Status', cell: (order) => <OrderStatusChip status={order.orderStatus} /> },
    {
      key: 'paymentStatus',
      header: 'Payment',
      cell: (order) => (
        <span className="flex flex-wrap items-center justify-end gap-1.5 md:justify-start">
          <PaymentStatusChip status={order.paymentStatus} />
          {order.paymentMethod && <span className="text-xs text-ink-muted">{order.paymentMethod === 'cod' ? 'COD' : 'Online'}</span>}
        </span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      actions: true,
      align: 'right',
      cell: (order) => (
        <Button variant="ghost" size="sm" aria-label={`Open order ${order.orderNumber}`} onClick={() => router.push(`/admin/orders/${order._id}`)}>
          <span className="md:sr-only">Open</span>
          <ChevronRight aria-hidden="true" />
        </Button>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Orders"
        description="Every order, newest first. Open one to move it along, add tracking or see what was bought."
        actions={<SyncShipmentsButton />}
      />

      <section className="adm-panel">
        <FilterBar>
          <div className="adm-grow flex min-w-0 gap-2">
            <SearchField
              className="min-w-0 flex-1"
              label="Search by order number or customer"
              placeholder="Search by order # or customer..."
              value={searchQuery}
              onChange={setSearchQuery}
              onSubmit={handleSearch}
            />
            <Button onClick={handleSearch}>Search</Button>
          </div>
          <Select
            value={statusFilter}
            onValueChange={(value) => {
              setStatusFilter(value);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-full sm:w-[170px]" aria-label="Order status">
              <SelectValue placeholder="Order status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="confirmed">Confirmed</SelectItem>
              <SelectItem value="processing">Processing</SelectItem>
              <SelectItem value="shipped">Shipped</SelectItem>
              <SelectItem value="delivered">Delivered</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={paymentFilter}
            onValueChange={(value) => {
              setPaymentFilter(value);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-full sm:w-[170px]" aria-label="Payment status">
              <SelectValue placeholder="Payment status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All payments</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
              <SelectItem value="refunded">Refunded</SelectItem>
            </SelectContent>
          </Select>
        </FilterBar>
        <DataTable
          label="Orders"
          columns={columns}
          rows={orders}
          rowKey={(order) => order._id}
          loading={loading}
          error={error}
          onRetry={reload}
          onRowClick={(order) => router.push(`/admin/orders/${order._id}`)}
          empty={
            filtered
              ? { icon: <ShoppingCart />, title: 'No orders match', description: 'Try another order number or name, or clear the filters.' }
              : { icon: <ShoppingCart />, title: 'No orders yet', description: 'Orders appear here as soon as a customer places one.' }
          }
        />
        <Pagination page={page} totalPages={pagination.pages} onPage={setPage} total={loading ? undefined : pagination.total} noun={pagination.total === 1 ? 'order' : 'orders'} />
      </section>
    </div>
  );
}
