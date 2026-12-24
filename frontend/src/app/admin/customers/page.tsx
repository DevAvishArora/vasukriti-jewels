'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight, Users } from 'lucide-react';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ActiveChip, FilterBar, PageHeader, Pagination, SearchField, StatusChip, formatDate, formatINR } from '@/components/admin/kit';
import { DataTable, type Column } from '@/components/admin/data-table';

interface Customer {
  _id: string;
  fullName: string;
  email: string;
  phone?: string;
  isActive: boolean;
  isVerified: boolean;
  createdAt: string;
  orderCount: number;
  totalSpent: number;
}

interface CustomerStats {
  totalCustomers: number;
  activeCustomers: number;
  verifiedCustomers: number;
  newCustomersThisMonth: number;
}

/** "12% of all", or nothing when there are no customers yet. */
const share = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(0)}% of all` : '');

export default function CustomersPage() {
  const router = useRouter();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [stats, setStats] = useState<CustomerStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [verifiedFilter, setVerifiedFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, pages: 0 });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    axiosInstance
      .get('/customers/analytics/stats')
      .then((response) => active && setStats(response.data.data.overview))
      .catch(() => {
        // The figures are a summary; the list below still works without them
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setError('');
        const params = new URLSearchParams({ page: String(page), limit: '20' });
        if (searchQuery.trim()) params.append('search', searchQuery.trim());
        if (statusFilter !== 'all') params.append('isActive', statusFilter);
        if (verifiedFilter !== 'all') params.append('isVerified', verifiedFilter);
        const response = await axiosInstance.get(`/customers?${params.toString()}`);
        if (!active) return;
        setCustomers(response.data.data.customers ?? []);
        setPagination(response.data.data.pagination ?? { total: 0, pages: 0 });
      } catch (err) {
        if (active) setError(errorMessage(err, 'Customers could not be loaded'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // The search runs on Search or Enter, not on every key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, verifiedFilter, page, reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);
  const handleSearch = (event?: React.FormEvent) => {
    event?.preventDefault();
    setPage(1);
    reload();
  };

  const columns: Column<Customer>[] = [
    {
      key: 'customer',
      header: 'Customer',
      primary: true,
      cell: (customer) => (
        <div className="flex min-w-[200px] items-center gap-3">
          <span className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-full border border-gilt-500 font-display text-jade-800" aria-hidden="true">
            {customer.fullName.charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="truncate font-bold">{customer.fullName}</p>
            <p className="truncate text-xs text-ink-muted">{customer.email}</p>
          </div>
        </div>
      ),
    },
    { key: 'phone', header: 'Phone', hideOnMobile: true, cell: (customer) => customer.phone || <span className="text-ink-muted">—</span> },
    { key: 'orders', header: 'Orders', align: 'right', cell: (customer) => customer.orderCount },
    { key: 'totalSpent', header: 'Spent', align: 'right', cell: (customer) => <span className="font-bold">{formatINR(customer.totalSpent)}</span> },
    {
      key: 'status',
      header: 'Status',
      cell: (customer) => (
        <span className="flex flex-wrap items-center justify-end gap-1.5 md:justify-start">
          <ActiveChip active={customer.isActive} />
          {customer.isVerified ? <StatusChip tone="info">Verified</StatusChip> : <StatusChip tone="warning">Unverified</StatusChip>}
        </span>
      ),
    },
    { key: 'joined', header: 'Joined', hideOnMobile: true, cell: (customer) => <span className="adm-nowrap">{formatDate(customer.createdAt)}</span> },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      actions: true,
      align: 'right',
      cell: (customer) => (
        <Button variant="ghost" size="sm" aria-label={`View ${customer.fullName}`} onClick={() => router.push(`/admin/customers/${customer._id}`)}>
          <span className="md:sr-only">View</span>
          <ChevronRight aria-hidden="true" />
        </Button>
      ),
    },
  ];

  const filtered = Boolean(searchQuery.trim()) || statusFilter !== 'all' || verifiedFilter !== 'all';

  return (
    <div>
      <PageHeader title="Customers" description="People with an account at the shop, with what they have ordered." />

      <section className="adm-panel mb-5" aria-label="Customer summary">
        <div className="adm-kpis">
          {[
            { label: 'Customers', value: stats?.totalCustomers, note: 'With an account' },
            { label: 'Active', value: stats?.activeCustomers, note: stats ? share(stats.activeCustomers, stats.totalCustomers) : '' },
            { label: 'Verified email', value: stats?.verifiedCustomers, note: stats ? share(stats.verifiedCustomers, stats.totalCustomers) : '' },
            { label: 'New this month', value: stats?.newCustomersThisMonth, note: 'Joined since the 1st' },
          ].map((kpi) => (
            <div key={kpi.label} className="adm-kpi">
              <p className="adm-kpi-label">{kpi.label}</p>
              {kpi.value === undefined ? (
                <span className="adm-skeleton mt-3" style={{ height: 24, width: '40%' }} />
              ) : (
                <p className="adm-kpi-value">{kpi.value}</p>
              )}
              <p className="adm-kpi-note">{kpi.note || '\u00a0'}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="adm-panel">
        <form onSubmit={handleSearch}>
          <FilterBar>
            <div className="adm-grow flex min-w-0 gap-2">
              <SearchField
                className="min-w-0 flex-1"
                label="Search customers by name or email"
                placeholder="Search by name or email..."
                value={searchQuery}
                onChange={setSearchQuery}
              />
              <Button type="submit">Search</Button>
            </div>
            <Select
              value={statusFilter}
              onValueChange={(value) => {
                setStatusFilter(value);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-full sm:w-[160px]" aria-label="Account status">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All accounts</SelectItem>
                <SelectItem value="true">Active</SelectItem>
                <SelectItem value="false">Inactive</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={verifiedFilter}
              onValueChange={(value) => {
                setVerifiedFilter(value);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-full sm:w-[160px]" aria-label="Email verification">
                <SelectValue placeholder="Verification" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any email</SelectItem>
                <SelectItem value="true">Verified</SelectItem>
                <SelectItem value="false">Unverified</SelectItem>
              </SelectContent>
            </Select>
          </FilterBar>
        </form>
        <DataTable
          label="Customers"
          columns={columns}
          rows={customers}
          rowKey={(customer) => customer._id}
          loading={loading}
          error={error}
          onRetry={reload}
          onRowClick={(customer) => router.push(`/admin/customers/${customer._id}`)}
          empty={
            filtered
              ? { icon: <Users />, title: 'No customers match', description: 'Try another name or email, or clear the filters.' }
              : { icon: <Users />, title: 'No customers yet', description: 'Customers appear here when they create an account or place an order.' }
          }
        />
        <Pagination page={page} totalPages={pagination.pages} onPage={setPage} total={loading ? undefined : pagination.total} noun={pagination.total === 1 ? 'customer' : 'customers'} />
      </section>
    </div>
  );
}
