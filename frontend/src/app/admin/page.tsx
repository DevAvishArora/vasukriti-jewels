'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Package, PackageCheck, ArrowRight, ArrowDownRight, ArrowUpRight } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { loaderFor } from '@/lib/image-loader';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  EmptyState,
  ErrorState,
  OrderStatusChip,
  PageHeader,
  Panel,
  PaymentStatusChip,
  SkeletonLines,
  formatDate,
  formatINR,
  humanise,
} from '@/components/admin/kit';
import { DataTable, type Column } from '@/components/admin/data-table';

interface DashboardStats {
  revenue: { total: number; growth: number; orders: number; avgOrderValue: number };
  orders: { total: number; growth: number; byStatus: Array<{ _id: string; count: number }> };
  customers: { total: number; new: number };
  topProducts: Array<{ productId: string; name: string; image?: { url: string; alt: string }; totalQuantity: number; totalRevenue: number }>;
  lowStockProducts: Array<{ _id: string; name: string; stock: number; images: Array<{ url: string; alt: string }> }>;
}

interface RevenuePoint {
  _id: { day?: number; month: number; year: number };
  revenue: number;
  orders: number;
}

interface CategorySales {
  _id: string;
  name: string;
  totalRevenue: number;
  totalQuantity: number;
}

interface RecentOrder {
  _id: string;
  orderNumber: string;
  user?: { fullName?: string } | null;
  shippingAddress?: { fullName?: string };
  totalAmount: number;
  orderStatus: string;
  paymentStatus: string;
  paymentMethod?: string;
  createdAt: string;
}

const PERIODS = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: '365', label: 'Last 12 months' },
];

const CHART_INK = '#5a615b';
const CHART_GRID = '#e6dcc8';
const tooltipStyle = { background: '#fffdf8', border: '1px solid #e6dcc8', borderRadius: 0, fontSize: 13 };

/** Growth against the previous period of the same length, with an arrow and a word, not colour alone. */
function Growth({ value }: Readonly<{ value: number }>) {
  if (!Number.isFinite(value)) return null;
  if (Math.abs(value) < 0.05) return <p className="adm-kpi-note">No change on the previous period</p>;
  const up = value > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <p className="adm-kpi-note flex items-center gap-1">
      <span className={up ? 'adm-trend-up inline-flex items-center' : 'adm-trend-down inline-flex items-center'}>
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="sr-only">{up ? 'Up' : 'Down'}</span>
        {Math.abs(value).toFixed(1)}%
      </span>
      vs previous period
    </p>
  );
}

function Kpi({ label, value, testId, children }: Readonly<{ label: string; value: string; testId: string; children?: React.ReactNode }>) {
  return (
    <div className="adm-kpi" data-testid={testId}>
      <p className="adm-kpi-label">{label}</p>
      <p className="adm-kpi-value" data-testid={`${testId}-value`}>
        {value}
      </p>
      {children}
    </div>
  );
}

export default function AdminDashboard() {
  const router = useRouter();
  const [period, setPeriod] = useState('30');
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [revenue, setRevenue] = useState<RevenuePoint[]>([]);
  const [categories, setCategories] = useState<CategorySales[]>([]);
  const [recent, setRecent] = useState<RecentOrder[] | null>(null);
  const [recentError, setRecentError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  useEffect(() => {
    let active = true;
    // Debounced, and one request at a time, to stay inside the API's rate limits
    const timer = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const dashboard = await axiosInstance.get(`/analytics/dashboard?period=${period}`);
        if (!active) return;
        setStats(dashboard.data.data);
        const trend = await axiosInstance.get(`/analytics/revenue?period=${period}&groupBy=day`);
        if (!active) return;
        setRevenue(trend.data.data.revenueData ?? []);
        const byCategory = await axiosInstance.get(`/analytics/sales-by-category?period=${period}`);
        if (!active) return;
        setCategories(byCategory.data.data.salesByCategory ?? []);
      } catch (err) {
        if (!active) return;
        const status = (err as { response?: { status?: number } }).response?.status;
        setError(status === 429 ? 'Too many requests. Wait a moment and try again.' : errorMessage(err, 'The dashboard could not be loaded.'));
      } finally {
        if (active) setLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [period, reloadKey]);

  // The latest orders, whatever the period
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setRecentError('');
        const response = await axiosInstance.get('/orders?limit=6&sortBy=createdAt&sortOrder=desc');
        if (active) setRecent(response.data.data.orders ?? []);
      } catch (err) {
        if (active) setRecentError(errorMessage(err, 'Recent orders could not be loaded.'));
      }
    })();
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const periodPicker = (
    <Select value={period} onValueChange={setPeriod}>
      <SelectTrigger className="w-full sm:w-[180px]" aria-label="Period">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {PERIODS.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const recentColumns: Column<RecentOrder>[] = [
    {
      key: 'order',
      header: 'Order',
      primary: true,
      cell: (order) => (
        <div className="min-w-0">
          <Link href={`/admin/orders/${order._id}`} className="font-bold text-jade-800 hover:underline" onClick={(e) => e.stopPropagation()}>
            {order.orderNumber}
          </Link>
          <p className="truncate text-xs text-ink-muted">{order.user?.fullName || order.shippingAddress?.fullName || 'Guest'}</p>
        </div>
      ),
    },
    { key: 'date', header: 'Placed', cell: (order) => <span className="adm-nowrap">{formatDate(order.createdAt)}</span> },
    { key: 'status', header: 'Status', cell: (order) => <OrderStatusChip status={order.orderStatus} /> },
    {
      key: 'payment',
      header: 'Payment',
      cell: (order) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <PaymentStatusChip status={order.paymentStatus} />
          {order.paymentMethod && <span className="text-xs text-ink-muted">{order.paymentMethod === 'cod' ? 'COD' : humanise(order.paymentMethod)}</span>}
        </span>
      ),
    },
    { key: 'total', header: 'Total', align: 'right', cell: (order) => <span className="font-bold">{formatINR(order.totalAmount)}</span> },
  ];

  const trend = revenue.map((point) => ({
    date: point._id.day ? `${point._id.day}/${point._id.month}` : `${point._id.month}/${point._id.year}`,
    revenue: point.revenue,
  }));
  const byStatus = (stats?.orders.byStatus ?? []).map((row) => ({ status: humanise(row._id), count: row.count }));

  return (
    <div>
      <PageHeader title="Dashboard" description="How the shop is doing, and what needs attention today." actions={periodPicker} />

      {error && !loading ? (
        <Panel>
          <ErrorState message={error} onRetry={reload} />
        </Panel>
      ) : (
        <div className="grid gap-5">
          <section className="adm-panel" aria-label="Key figures">
            {loading || !stats ? (
              <div className="adm-kpis">
                {['Total Revenue', 'Total Orders', 'Avg Order Value', 'New Customers'].map((label) => (
                  <div key={label} className="adm-kpi">
                    <p className="adm-kpi-label">{label}</p>
                    <span className="adm-skeleton mt-3" style={{ height: 24, width: '60%' }} />
                  </div>
                ))}
              </div>
            ) : (
              <div className="adm-kpis">
                <Kpi label="Total Revenue" value={formatINR(stats.revenue.total)} testId="kpi-revenue">
                  <Growth value={stats.revenue.growth} />
                </Kpi>
                <Kpi label="Total Orders" value={String(stats.orders.total)} testId="kpi-orders">
                  <Growth value={stats.orders.growth} />
                </Kpi>
                <Kpi label="Avg Order Value" value={formatINR(stats.revenue.avgOrderValue)} testId="kpi-aov">
                  <p className="adm-kpi-note">Per paid order</p>
                </Kpi>
                <Kpi label="New Customers" value={String(stats.customers.new)} testId="kpi-customers">
                  <p className="adm-kpi-note">
                    <span className="adm-num">{stats.customers.total}</span> customers in all
                  </p>
                </Kpi>
              </div>
            )}
          </section>

          <div className="grid items-start gap-5 xl:grid-cols-3">
            <Panel
              title="Recent orders"
              className="xl:col-span-2"
              flush
              actions={
                <Button variant="ghost" size="sm" asChild>
                  <Link href="/admin/orders">
                    All orders
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
              }
            >
              <DataTable
                label="Recent orders"
                columns={recentColumns}
                rows={recent ?? []}
                rowKey={(order) => order._id}
                loading={recent === null && !recentError}
                error={recentError}
                onRetry={reload}
                skeletonRows={5}
                onRowClick={(order) => router.push(`/admin/orders/${order._id}`)}
                empty={{ icon: <Package />, title: 'No orders yet', description: 'New orders appear here as soon as they are placed.' }}
              />
            </Panel>

            <Panel title="Low stock" description="Active pieces with fewer than 10 left" flush>
              {loading || !stats ? (
                <div className="adm-panel-body">
                  <SkeletonLines lines={5} label="Loading low stock" />
                </div>
              ) : stats.lowStockProducts.length === 0 ? (
                <EmptyState icon={<PackageCheck />} title="Stock looks healthy" description="No active piece is running low." />
              ) : (
                <ul>
                  {stats.lowStockProducts.map((product) => (
                    <li key={product._id} className="adm-card-row flex items-center gap-3">
                      {product.images?.[0]?.url ? (
                        <Image
                          src={product.images[0].url}
                          loader={loaderFor(product.images[0].url)}
                          alt=""
                          width={44}
                          height={44}
                          className="adm-thumb"
                        />
                      ) : (
                        <span className="adm-thumb adm-thumb-empty">
                          <Package className="h-5 w-5" aria-hidden="true" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold">{product.name}</p>
                        <p className="text-xs text-ink-muted">Only {product.stock} left in stock</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <div className="adm-pagination justify-end">
                <Button variant="ghost" size="sm" asChild>
                  <Link href="/admin/inventory">
                    Inventory
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </Panel>
          </div>

          <div className="grid gap-5 xl:grid-cols-3">
            <Panel title="Revenue" description="Paid orders, by day" className="xl:col-span-2">
              {loading ? (
                <SkeletonLines lines={6} label="Loading revenue" />
              ) : trend.length === 0 ? (
                <EmptyState title="No revenue in this period" description="Paid online orders and delivered cash-on-delivery orders count here." />
              ) : (
                <div className="h-[260px]" role="img" aria-label={`Revenue by day, ${PERIODS.find((p) => p.value === period)?.label.toLowerCase()}`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={CHART_GRID} vertical={false} />
                      <XAxis dataKey="date" tick={{ fill: CHART_INK, fontSize: 12 }} tickLine={false} axisLine={{ stroke: CHART_GRID }} />
                      <YAxis tick={{ fill: CHART_INK, fontSize: 12 }} tickLine={false} axisLine={false} width={64} tickFormatter={(v: number) => formatINR(v)} />
                      <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [formatINR(v), 'Revenue']} />
                      <Line type="monotone" dataKey="revenue" stroke="#0e3b2e" strokeWidth={2} dot={false} activeDot={{ r: 4, fill: '#c6a15b', stroke: '#0e3b2e' }} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>

            <Panel title="Orders by status" description="Placed in this period">
              {loading ? (
                <SkeletonLines lines={5} label="Loading orders by status" />
              ) : byStatus.length === 0 ? (
                <EmptyState title="No orders in this period" />
              ) : (
                <div className="h-[260px]" role="img" aria-label={byStatus.map((row) => `${row.status}: ${row.count}`).join(', ')}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={byStatus} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
                      <CartesianGrid stroke={CHART_GRID} horizontal={false} />
                      <XAxis type="number" allowDecimals={false} tick={{ fill: CHART_INK, fontSize: 12 }} tickLine={false} axisLine={false} />
                      <YAxis type="category" dataKey="status" tick={{ fill: CHART_INK, fontSize: 12 }} tickLine={false} axisLine={false} width={84} />
                      <Tooltip contentStyle={tooltipStyle} cursor={{ fill: '#faf6ec' }} />
                      <Bar dataKey="count" name="Orders" fill="#174a3b" barSize={16} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Top selling pieces" flush>
              {loading || !stats ? (
                <div className="adm-panel-body">
                  <SkeletonLines lines={5} label="Loading top sellers" />
                </div>
              ) : stats.topProducts.length === 0 ? (
                <EmptyState title="No sales in this period" />
              ) : (
                <ol>
                  {stats.topProducts.slice(0, 5).map((product, index) => (
                    <li key={product.productId} className="adm-card-row flex items-center gap-3">
                      <span className="adm-num w-5 text-sm text-ink-muted">{index + 1}</span>
                      {product.image?.url ? (
                        <Image src={product.image.url} loader={loaderFor(product.image.url)} alt="" width={44} height={44} className="adm-thumb" />
                      ) : (
                        <span className="adm-thumb adm-thumb-empty">
                          <Package className="h-5 w-5" aria-hidden="true" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold">{product.name}</p>
                        <p className="text-xs text-ink-muted">
                          <span className="adm-num">{product.totalQuantity}</span> sold
                        </p>
                      </div>
                      <span className="adm-num text-sm font-bold">{formatINR(product.totalRevenue)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </Panel>

            <Panel title="Sales by category" flush>
              {loading ? (
                <div className="adm-panel-body">
                  <SkeletonLines lines={5} label="Loading sales by category" />
                </div>
              ) : categories.length === 0 ? (
                <EmptyState title="No sales in this period" />
              ) : (
                <ul>
                  {(() => {
                    const top = Math.max(...categories.map((c) => c.totalRevenue), 1);
                    return categories.slice(0, 6).map((category) => (
                      <li key={category._id} className="adm-card-row grid gap-1.5">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="truncate text-sm font-bold">{category.name}</span>
                          <span className="adm-num text-sm font-bold">{formatINR(category.totalRevenue)}</span>
                        </div>
                        <div className="adm-progress" aria-hidden="true">
                          <span style={{ width: `${Math.max(2, (category.totalRevenue / top) * 100)}%`, background: '#174a3b' }} />
                        </div>
                        <span className="text-xs text-ink-muted">
                          <span className="adm-num">{category.totalQuantity}</span> units
                        </span>
                      </li>
                    ));
                  })()}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
