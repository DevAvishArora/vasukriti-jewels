'use client';

import { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import { ArrowDownRight, ArrowUpRight, BarChart3, Package, PackageCheck } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import axiosInstance from '@/lib/axios-instance';
import { loaderFor } from '@/lib/image-loader';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { EmptyState, ErrorState, PageHeader, Panel, SkeletonLines, StatusChip, formatINR, humanise } from '@/components/admin/kit';
import { DataTable, type Column } from '@/components/admin/data-table';

interface DashboardStats {
  revenue: { total: number; growth: number; orders: number; avgOrderValue: number };
  orders: { total: number; growth: number; byStatus: Array<{ _id: string; count: number }> };
  customers: { total: number; new: number };
  topProducts: Array<{ productId: string; name: string; image?: { url: string; alt: string }; totalQuantity: number; totalRevenue: number }>;
  lowStockProducts: Array<{ _id: string; name: string; stock: number; images: Array<{ url: string; alt: string }> }>;
}

interface RevenueDataPoint {
  _id: { day?: number; month: number; year: number };
  revenue: number;
  orders: number;
}

interface CategorySales {
  _id: string;
  name: string;
  totalRevenue: number;
  totalQuantity: number;
  orderCount: number;
}

const PERIODS = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: '365', label: 'Last 12 months' },
];

const INK = '#5a615b';
const GRID = '#e6dcc8';
const tooltipStyle = { background: '#fffdf8', border: '1px solid #e6dcc8', borderRadius: 0, fontSize: 13 };

function Growth({ value }: Readonly<{ value: number }>) {
  if (!Number.isFinite(value)) return null;
  if (Math.abs(value) < 0.05) return <p className="adm-kpi-note">No change on the previous period</p>;
  const up = value > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <p className="adm-kpi-note flex items-center gap-1">
      <span className={`${up ? 'adm-trend-up' : 'adm-trend-down'} inline-flex items-center`}>
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="sr-only">{up ? 'Up' : 'Down'}</span>
        {Math.abs(value).toFixed(1)}%
      </span>
      vs previous period
    </p>
  );
}

type TopProduct = DashboardStats['topProducts'][number];

export default function AnalyticsPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [revenueData, setRevenueData] = useState<RevenueDataPoint[]>([]);
  const [salesByCategory, setSalesByCategory] = useState<CategorySales[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>('');
  const [period, setPeriod] = useState('30');
  const [reloadKey, setReloadKey] = useState(0);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  useEffect(() => {
    let active = true;
    // Debounced, and one request at a time with a short pause, to stay inside the rate limits
    const timer = setTimeout(async () => {
      try {
        setLoading(true);
        setError('');
        const dashboardRes = await axiosInstance.get(`/analytics/dashboard?period=${period}`);
        if (!active) return;
        setStats(dashboardRes.data.data);
        await new Promise((resolve) => setTimeout(resolve, 100));
        const revenueRes = await axiosInstance.get(`/analytics/revenue?period=${period}&groupBy=day`);
        if (!active) return;
        setRevenueData(revenueRes.data.data.revenueData ?? []);
        await new Promise((resolve) => setTimeout(resolve, 100));
        const categoryRes = await axiosInstance.get(`/analytics/sales-by-category?period=${period}`);
        if (!active) return;
        setSalesByCategory(categoryRes.data.data.salesByCategory ?? []);
      } catch (err) {
        if (!active) return;
        const status = (err as { response?: { status?: number } })?.response?.status;
        setError(status === 429 ? 'Too many requests. Please wait a moment and try again.' : 'Failed to load analytics data.');
      } finally {
        if (active) setLoading(false);
      }
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [period, reloadKey]);

  const periodLabel = PERIODS.find((p) => p.value === period)?.label ?? '';
  const trend = revenueData.map((point) => ({
    date: point._id.day ? `${point._id.day}/${point._id.month}` : `${point._id.month}/${point._id.year}`,
    revenue: point.revenue,
    orders: point.orders,
  }));
  const byStatus = (stats?.orders.byStatus ?? []).map((row) => ({ status: humanise(row._id), count: row.count }));

  const categoryColumns: Column<CategorySales>[] = [
    { key: 'name', header: 'Category', primary: true, cell: (row) => <span className="font-bold">{row.name}</span> },
    { key: 'orders', header: 'Orders', align: 'right', cell: (row) => row.orderCount ?? 0 },
    { key: 'units', header: 'Units', align: 'right', cell: (row) => row.totalQuantity ?? 0 },
    { key: 'revenue', header: 'Revenue', align: 'right', cell: (row) => <span className="font-bold">{formatINR(row.totalRevenue)}</span> },
  ];

  const productColumns: Column<TopProduct>[] = [
    {
      key: 'product',
      header: 'Piece',
      primary: true,
      cell: (product) => (
        <div className="flex min-w-[200px] items-center gap-3">
          {product.image?.url ? (
            <Image src={product.image.url} loader={loaderFor(product.image.url)} alt="" width={44} height={44} className="adm-thumb" />
          ) : (
            <span className="adm-thumb adm-thumb-empty">
              <Package className="h-5 w-5" aria-hidden="true" />
            </span>
          )}
          <span className="truncate font-bold">{product.name}</span>
        </div>
      ),
    },
    { key: 'units', header: 'Sold', align: 'right', cell: (product) => product.totalQuantity },
    { key: 'revenue', header: 'Revenue', align: 'right', cell: (product) => <span className="font-bold">{formatINR(product.totalRevenue)}</span> },
  ];

  return (
    <div>
      <PageHeader
        title="Analytics"
        description="Sales over a period, in detail. Revenue counts paid online orders and delivered cash-on-delivery orders."
        actions={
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
        }
      />

      {error && !loading ? (
        <Panel>
          <ErrorState message={error} onRetry={reload} />
        </Panel>
      ) : (
        <div className="grid gap-5">
          <section className="adm-panel" aria-label="Key figures">
            <div className="adm-kpis">
              {loading || !stats ? (
                ['Total Revenue', 'Total Orders', 'Avg Order Value', 'New Customers'].map((label) => (
                  <div key={label} className="adm-kpi">
                    <p className="adm-kpi-label">{label}</p>
                    <span className="adm-skeleton mt-3" style={{ height: 24, width: '60%' }} />
                  </div>
                ))
              ) : (
                <>
                  <div className="adm-kpi">
                    <p className="adm-kpi-label">Total Revenue</p>
                    <p className="adm-kpi-value">{formatINR(stats.revenue.total)}</p>
                    <Growth value={stats.revenue.growth} />
                  </div>
                  <div className="adm-kpi">
                    <p className="adm-kpi-label">Total Orders</p>
                    <p className="adm-kpi-value">{stats.orders.total}</p>
                    <Growth value={stats.orders.growth} />
                  </div>
                  <div className="adm-kpi">
                    <p className="adm-kpi-label">Avg Order Value</p>
                    <p className="adm-kpi-value">{formatINR(stats.revenue.avgOrderValue)}</p>
                    <p className="adm-kpi-note">Per paid order</p>
                  </div>
                  <div className="adm-kpi">
                    <p className="adm-kpi-label">New Customers</p>
                    <p className="adm-kpi-value">{stats.customers.new}</p>
                    <p className="adm-kpi-note">
                      <span className="adm-num">{stats.customers.total}</span> customers in all
                    </p>
                  </div>
                </>
              )}
            </div>
          </section>

          <div className="grid gap-5 xl:grid-cols-2">
            <Panel title="Revenue" description="By day">
              {loading ? (
                <SkeletonLines lines={6} label="Loading revenue" />
              ) : trend.length === 0 ? (
                <EmptyState icon={<BarChart3 />} title="No revenue in this period" />
              ) : (
                <div className="h-[260px]" role="img" aria-label={`Revenue by day, ${periodLabel.toLowerCase()}`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={GRID} vertical={false} />
                      <XAxis dataKey="date" tick={{ fill: INK, fontSize: 12 }} tickLine={false} axisLine={{ stroke: GRID }} />
                      <YAxis tick={{ fill: INK, fontSize: 12 }} tickLine={false} axisLine={false} width={64} tickFormatter={(v: number) => formatINR(v)} />
                      <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [formatINR(v), 'Revenue']} />
                      <Line type="monotone" dataKey="revenue" stroke="#0e3b2e" strokeWidth={2} dot={false} activeDot={{ r: 4, fill: '#c6a15b', stroke: '#0e3b2e' }} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
            <Panel title="Paid orders" description="By day">
              {loading ? (
                <SkeletonLines lines={6} label="Loading orders" />
              ) : trend.length === 0 ? (
                <EmptyState icon={<BarChart3 />} title="No paid orders in this period" />
              ) : (
                <div className="h-[260px]" role="img" aria-label={`Paid orders by day, ${periodLabel.toLowerCase()}`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={GRID} vertical={false} />
                      <XAxis dataKey="date" tick={{ fill: INK, fontSize: 12 }} tickLine={false} axisLine={{ stroke: GRID }} />
                      <YAxis allowDecimals={false} tick={{ fill: INK, fontSize: 12 }} tickLine={false} axisLine={false} width={40} />
                      <Tooltip contentStyle={tooltipStyle} cursor={{ fill: '#faf6ec' }} />
                      <Bar dataKey="orders" name="Orders" fill="#174a3b" isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
          </div>

          <div className="grid gap-5 xl:grid-cols-3">
            <Panel title="Orders by status" description="Placed in this period">
              {loading ? (
                <SkeletonLines lines={5} label="Loading orders by status" />
              ) : byStatus.length === 0 ? (
                <EmptyState title="No orders in this period" />
              ) : (
                <div className="h-[260px]" role="img" aria-label={byStatus.map((row) => `${row.status}: ${row.count}`).join(', ')}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={byStatus} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
                      <CartesianGrid stroke={GRID} horizontal={false} />
                      <XAxis type="number" allowDecimals={false} tick={{ fill: INK, fontSize: 12 }} tickLine={false} axisLine={false} />
                      <YAxis type="category" dataKey="status" tick={{ fill: INK, fontSize: 12 }} tickLine={false} axisLine={false} width={84} />
                      <Tooltip contentStyle={tooltipStyle} cursor={{ fill: '#faf6ec' }} />
                      <Bar dataKey="count" name="Orders" fill="#c6a15b" stroke="#7a5a1f" barSize={16} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
            <Panel title="Sales by category" className="xl:col-span-2" flush>
              <DataTable
                label="Sales by category"
                columns={categoryColumns}
                rows={salesByCategory}
                rowKey={(row) => row._id}
                loading={loading}
                skeletonRows={5}
                empty={{ title: 'No sales in this period' }}
              />
            </Panel>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Top selling pieces" flush>
              <DataTable
                label="Top selling pieces"
                columns={productColumns}
                rows={stats?.topProducts ?? []}
                rowKey={(product) => product.productId}
                loading={loading}
                skeletonRows={5}
                empty={{ icon: <Package />, title: 'No sales in this period' }}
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
                        <Image src={product.images[0].url} loader={loaderFor(product.images[0].url)} alt="" width={44} height={44} className="adm-thumb" />
                      ) : (
                        <span className="adm-thumb adm-thumb-empty">
                          <Package className="h-5 w-5" aria-hidden="true" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold">{product.name}</p>
                        <p className="text-xs text-ink-muted">Only {product.stock} left in stock</p>
                      </div>
                      <StatusChip tone="warning">{product.stock} left</StatusChip>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
