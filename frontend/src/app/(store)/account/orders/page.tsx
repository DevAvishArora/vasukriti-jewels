'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { m } from 'framer-motion';
import {
  Package,
  Search,
  ChevronRight,
  Calendar,
  MapPin,
  CreditCard,
  Eye,
  Loader2,
  Filter,
} from 'lucide-react';
import Image from 'next/image';
import { AccountLayout } from '@/components/client/account/account-layout';
import { useRequireAuth } from '@/hooks/use-require-auth';
import axiosInstance from '@/lib/axios-instance';
import type { Order } from '@/types';

const statusColors = {
  pending: 'bg-gilt-100/60 text-gilt-800 border-gilt-500',
  confirmed: 'bg-jade-200/30 text-jade-800 border-jade-300',
  processing: 'bg-jade-200/30 text-jade-800 border-jade-300',
  shipped: 'bg-jade-200/30 text-jade-800 border-jade-300',
  delivered: 'bg-jade-200/30 text-jade-800 border-jade-300',
  cancelled: 'bg-ruby/5 text-ruby border-ruby/30',
};

const statusFilters = [
  { label: 'All Orders', value: '' },
  { label: 'Pending', value: 'pending' },
  { label: 'Processing', value: 'processing' },
  { label: 'Shipped', value: 'shipped' },
  { label: 'Delivered', value: 'delivered' },
  { label: 'Cancelled', value: 'cancelled' },
];

export default function OrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [filteredOrders, setFilteredOrders] = useState<Order[]>([]);

  const { ready } = useRequireAuth();
  useEffect(() => {
    // Only once logged in: a guest is sent to the login page instead
    if (!ready) return;
    const loadOrders = async () => {
      try {
        setLoading(true);
        const response = await axiosInstance.get('/orders/my-orders');
        const orderData = response.data.data?.orders || response.data.data || [];
        setOrders(orderData);
        setFilteredOrders(orderData);
      } catch (error) {
        console.error('Failed to fetch orders:', error);
      } finally {
        setLoading(false);
      }
    };

    loadOrders();
  }, [ready]);

  // Filter orders
  useEffect(() => {
    let filtered = [...orders];

    // Filter by status
    if (statusFilter) {
      filtered = filtered.filter((order) => order.orderStatus === statusFilter);
    }

    // Filter by search query
    if (searchQuery) {
      filtered = filtered.filter(
        (order) =>
          order.orderNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
          order.items.some((item) =>
            item.name.toLowerCase().includes(searchQuery.toLowerCase())
          )
      );
    }

    setFilteredOrders(filtered);
  }, [orders, statusFilter, searchQuery]);

  const getStatusBadgeClass = (status: string) => {
    return statusColors[status as keyof typeof statusColors] || 'bg-ivory text-ink border-rule';
  };

  if (loading) {
    return (
      <AccountLayout>
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin" style={{ color: 'var(--color-gilt-700)' }} />
        </div>
      </AccountLayout>
    );
  }

  return (
    <AccountLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="bg-paper border border-rule p-6">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="font-display font-normal text-jade-800 text-2xl">My Orders</h2>
              <p className="text-xs uppercase tracking-wider text-ink-muted mt-1">
                Track and manage your orders
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Package className="h-6 w-6" strokeWidth={1} style={{ color: 'var(--color-gilt-700)' }} />
              <span className="text-3xl text-ink">
                {orders.length}
              </span>
            </div>
          </div>

          {/* Search and Filters */}
          <div className="space-y-4">
            {/* Search Bar */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted" strokeWidth={1} />
              <input
                type="search"
                placeholder="Search by order number or product name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-3 border border-rule text-base text-ink placeholder:text-ink-muted focus:outline-none focus:border-jade-800 transition-colors"
              />
            </div>

            {/* Status Filters */}
            <div className="flex items-center gap-2 overflow-x-auto pb-2">
              <Filter className="h-4 w-4 text-ink-muted flex-shrink-0" strokeWidth={1} />
              {statusFilters.map((filter) => (
                <button
                  key={filter.value}
                  onClick={() => setStatusFilter(filter.value)}
                  className={`inline-flex min-h-11 items-center px-4 py-2 text-xs uppercase tracking-wider whitespace-nowrap transition-colors ${
                    statusFilter === filter.value
                      ? 'border border-jade-800 text-ink'
                      : 'border border-rule text-ink-muted hover:border-jade-800'
                  }`}
                >
                  {filter.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Orders List */}
        {filteredOrders.length === 0 ? (
          <m.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-paper border border-rule p-12 text-center"
          >
            <Package className="h-16 w-16 text-jade-300 mx-auto mb-4" strokeWidth={1} />
            <h3 className="font-display font-normal text-jade-800 text-xl mb-2">
              {searchQuery || statusFilter ? 'No orders found' : 'No orders yet'}
            </h3>
            <p className="text-sm text-ink-muted mb-6">
              {searchQuery || statusFilter
                ? 'Try adjusting your search or filters'
                : 'Start shopping to see your orders here'}
            </p>
            {!searchQuery && !statusFilter && (
              <button
                onClick={() => router.push('/shop')}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm uppercase tracking-wider text-white hover:opacity-90 transition-opacity"
                style={{ backgroundColor: 'var(--color-jade-800)' }}
              >
                Start Shopping
              </button>
            )}
          </m.div>
        ) : (
          <div className="space-y-4">
            {filteredOrders.map((order, index) => (
              <m.div
                key={order._id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.05 }}
                className="bg-paper border border-rule hover:border-jade-800 transition-colors"
              >
                {/* Order Header */}
                <div className="bg-ivory border-b border-rule px-4 py-4 sm:px-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    {/* Number and date wrap onto two lines on a narrow phone (order numbers are long) */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <div className="min-w-0">
                        <p className="text-xs uppercase tracking-wider text-ink-muted">Order Number</p>
                        <p className="break-all text-ink tracking-wide">
                          {order.orderNumber}
                        </p>
                      </div>
                      <div className="hidden h-8 w-px bg-rule sm:block" />
                      <div>
                        <p className="text-xs uppercase tracking-wider text-ink-muted">Order Date</p>
                        <p className="whitespace-nowrap text-ink flex items-center gap-1">
                          <Calendar className="h-3 w-3" strokeWidth={1} />
                          {new Date(order.createdAt).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`${getStatusBadgeClass(
                        order.orderStatus
                      )} border px-3 py-1 text-xs  uppercase tracking-wider`}
                    >
                      {order.orderStatus}
                    </span>
                  </div>
                </div>

                {/* Order Items */}
                <div className="p-6">
                  <div className="space-y-4">
                    {order.items.slice(0, 2).map((item) => (
                      <div
                        key={typeof item.product === 'string' ? item.product : item.product._id}
                        className="flex gap-4"
                      >
                        <div className="relative h-16 w-16 flex-shrink-0 bg-ivory border border-rule">
                          <Image
                            src={item.image || '/placeholder-product.jpg'}
                            alt={item.name}
                            fill
                            className="object-cover"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h4 className="text-ink truncate tracking-wide">
                            {item.name}
                          </h4>
                          <p className="text-xs text-ink-muted uppercase tracking-wider">
                            Qty: {item.quantity} × ₹{item.price.toLocaleString('en-IN')}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-ink">
                            ₹{item.subtotal.toLocaleString('en-IN')}
                          </p>
                        </div>
                      </div>
                    ))}

                    {order.items.length > 2 && (
                      <p className="text-xs uppercase tracking-wider text-ink-muted pl-20">
                        + {order.items.length - 2} more item
                        {order.items.length - 2 > 1 ? 's' : ''}
                      </p>
                    )}
                  </div>

                  {/* Order Details */}
                  <div className="mt-6 pt-6 border-t border-rule">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {/* Total Amount */}
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 border border-rule flex items-center justify-center">
                          <CreditCard className="h-4 w-4 text-ink" strokeWidth={1} />
                        </div>
                        <div>
                          <p className="text-xs uppercase tracking-wider text-ink-muted">Total Amount</p>
                          <p className="text-ink">
                            ₹{order.totalAmount.toLocaleString('en-IN')}
                          </p>
                        </div>
                      </div>

                      {/* Payment Method */}
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 border border-rule flex items-center justify-center">
                          <CreditCard className="h-4 w-4 text-ink" strokeWidth={1} />
                        </div>
                        <div>
                          <p className="text-xs uppercase tracking-wider text-ink-muted">Payment</p>
                          <p className="text-ink">
                            {order.paymentMethod === 'cod' ? 'Cash on Delivery' : order.paymentMethod}
                          </p>
                        </div>
                      </div>

                      {/* Delivery Address */}
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 border border-rule flex items-center justify-center">
                          <MapPin className="h-4 w-4 text-ink" strokeWidth={1} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs uppercase tracking-wider text-ink-muted">Delivery to</p>
                          <p className="text-ink truncate">
                            {order.shippingAddress.city}, {order.shippingAddress.state}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Action Button */}
                  <div className="mt-6 pt-6 border-t border-rule">
                    <button
                      onClick={() => router.push(`/orders/${order._id}`)}
                      className="w-full sm:w-auto px-6 py-3 border border-rule hover:border-jade-800 text-sm uppercase tracking-wider text-ink transition-colors flex items-center justify-center gap-2"
                    >
                      <Eye className="h-4 w-4" strokeWidth={1} />
                      View Order Details
                      <ChevronRight className="h-4 w-4" strokeWidth={1} />
                    </button>
                  </div>
                </div>
              </m.div>
            ))}
          </div>
        )}
      </div>
    </AccountLayout>
  );
}
