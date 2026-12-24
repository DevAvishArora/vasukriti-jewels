'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Pencil, Plus, Ticket, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios';
import { errorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FilterBar, PageHeader, Pagination, SearchField, StatusChip, formatDate, formatINR, type Tone } from '@/components/admin/kit';
import { DataTable, type Column } from '@/components/admin/data-table';
import { useConfirm } from '@/components/admin/confirm';

interface Coupon {
  _id: string;
  code: string;
  description: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  minimumOrderValue: number;
  maximumDiscount?: number;
  validFrom: string;
  validUntil: string;
  usageLimit?: number;
  usedCount: number;
  isActive: boolean;
  createdAt: string;
}

interface Stats {
  total: number;
  active: number;
  expired: number;
  totalUsage: number;
}

type CouponStatus = 'active' | 'upcoming' | 'expired' | 'exhausted' | 'inactive';

const STATUS: Record<CouponStatus, { label: string; tone: Tone }> = {
  active: { label: 'Running', tone: 'success' },
  upcoming: { label: 'Upcoming', tone: 'info' },
  expired: { label: 'Expired', tone: 'danger' },
  exhausted: { label: 'Used up', tone: 'warning' },
  inactive: { label: 'Turned off', tone: 'neutral' },
};

function couponStatus(coupon: Coupon): CouponStatus {
  const now = new Date();
  if (!coupon.isActive) return 'inactive';
  if (new Date(coupon.validFrom) > now) return 'upcoming';
  if (new Date(coupon.validUntil) < now) return 'expired';
  if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) return 'exhausted';
  return 'active';
}

export default function CouponsPage() {
  const router = useRouter();
  const confirm = useConfirm();
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    axiosInstance
      .get('/coupons/stats')
      .then((response) => active && setStats(response.data.data))
      .catch(() => {
        // The figures are a summary; the list below still works without them
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  useEffect(() => {
    let active = true;
    // Debounced while typing a search
    const timer = setTimeout(async () => {
      try {
        setLoading(true);
        setError('');
        const params: Record<string, string | number> = { page: currentPage, limit: 20 };
        if (searchQuery.trim()) params.search = searchQuery.trim();
        if (statusFilter !== 'all') params.status = statusFilter;
        if (typeFilter !== 'all') params.type = typeFilter;
        const response = await axiosInstance.get('/coupons', { params });
        if (!active) return;
        setCoupons(response.data.data.coupons ?? []);
        setTotalPages(response.data.data.pagination?.pages ?? 1);
        setTotal(response.data.data.pagination?.total ?? response.data.data.coupons?.length ?? 0);
      } catch (err) {
        if (active) setError(errorMessage(err, 'Coupons could not be loaded'));
      } finally {
        if (active) setLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchQuery, statusFilter, typeFilter, currentPage, reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);

  const toggleCouponStatus = async (coupon: Coupon) => {
    try {
      await axiosInstance.patch(`/coupons/${coupon._id}/toggle`);
      toast.success(coupon.isActive ? `${coupon.code} turned off` : `${coupon.code} turned on`);
      reload();
    } catch (err) {
      toast.error(errorMessage(err, 'The coupon could not be switched'));
    }
  };

  const handleDelete = async (coupon: Coupon) => {
    const ok = await confirm({
      title: `Delete coupon ${coupon.code}?`,
      description: 'Customers can no longer use it. This cannot be undone; to pause a coupon, turn it off instead.',
      confirmLabel: 'Delete coupon',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await axiosInstance.delete(`/coupons/${coupon._id}`);
      toast.success(`Coupon ${coupon.code} deleted`);
      reload();
    } catch (err) {
      toast.error(errorMessage(err, 'The coupon could not be deleted'));
    }
  };

  const columns: Column<Coupon>[] = [
    {
      key: 'code',
      header: 'Code',
      primary: true,
      cell: (coupon) => (
        <div className="min-w-0 max-w-[260px]">
          <p className="font-bold tracking-wide text-jade-800">{coupon.code}</p>
          <p className="truncate text-xs text-ink-muted">{coupon.description}</p>
        </div>
      ),
    },
    {
      key: 'discount',
      header: 'Discount',
      align: 'right',
      cell: (coupon) => (
        <div>
          <p className="font-bold">{coupon.discountType === 'percentage' ? `${coupon.discountValue}%` : formatINR(coupon.discountValue)}</p>
          {coupon.maximumDiscount != null && coupon.maximumDiscount > 0 && <p className="text-xs text-ink-muted">up to {formatINR(coupon.maximumDiscount)}</p>}
        </div>
      ),
    },
    {
      key: 'minimum',
      header: 'Min. order',
      align: 'right',
      hideOnMobile: true,
      cell: (coupon) => (coupon.minimumOrderValue > 0 ? formatINR(coupon.minimumOrderValue) : <span className="text-ink-muted">None</span>),
    },
    {
      key: 'valid',
      header: 'Valid',
      cell: (coupon) => (
        <span className="adm-nowrap text-sm">
          {formatDate(coupon.validFrom)} – {formatDate(coupon.validUntil)}
        </span>
      ),
    },
    {
      key: 'usage',
      header: 'Used',
      align: 'right',
      cell: (coupon) => (
        <span>
          {coupon.usedCount}
          {coupon.usageLimit ? <span className="text-ink-muted"> / {coupon.usageLimit}</span> : null}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (coupon) => {
        const status = STATUS[couponStatus(coupon)];
        return <StatusChip tone={status.tone}>{status.label}</StatusChip>;
      },
    },
    {
      key: 'active',
      header: 'On',
      cell: (coupon) => (
        <Switch
          checked={coupon.isActive}
          aria-label={coupon.isActive ? `Turn off coupon ${coupon.code}` : `Turn on coupon ${coupon.code}`}
          onCheckedChange={() => toggleCouponStatus(coupon)}
          onClick={(e) => e.stopPropagation()}
        />
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      actions: true,
      align: 'right',
      cell: (coupon) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" aria-label={`Edit coupon ${coupon.code}`} onClick={(e) => { e.stopPropagation(); router.push(`/admin/coupons/${coupon._id}/edit`); }}>
            <Pencil aria-hidden="true" />
            <span className="md:sr-only">Edit</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-ruby hover:text-ruby"
            aria-label={`Delete coupon ${coupon.code}`}
            onClick={(e) => { e.stopPropagation(); handleDelete(coupon); }}
          >
            <Trash2 aria-hidden="true" />
            <span className="md:sr-only">Delete</span>
          </Button>
        </div>
      ),
    },
  ];

  const filtered = Boolean(searchQuery.trim()) || statusFilter !== 'all' || typeFilter !== 'all';

  return (
    <div>
      <PageHeader
        title="Coupons"
        description="Codes customers enter at checkout. Turn one off to pause it without deleting it."
        actions={
          <Button onClick={() => router.push('/admin/coupons/create')}>
            <Plus aria-hidden="true" />
            Create Coupon
          </Button>
        }
      />

      <section className="adm-panel mb-5" aria-label="Coupon summary">
        <div className="adm-kpis">
          {[
            { label: 'Coupons', value: stats?.total, note: 'All codes' },
            { label: 'Running', value: stats?.active, note: 'Can be used now' },
            { label: 'Expired', value: stats?.expired, note: 'Past their end date' },
            { label: 'Times used', value: stats?.totalUsage, note: 'Across all codes' },
          ].map((kpi) => (
            <div key={kpi.label} className="adm-kpi">
              <p className="adm-kpi-label">{kpi.label}</p>
              {kpi.value === undefined ? (
                <span className="adm-skeleton mt-3" style={{ height: 24, width: '40%' }} />
              ) : (
                <p className="adm-kpi-value">{kpi.value}</p>
              )}
              <p className="adm-kpi-note">{kpi.note}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="adm-panel">
        <FilterBar>
          <SearchField
            className="adm-grow"
            label="Search coupons by code or description"
            placeholder="Search by code or description..."
            value={searchQuery}
            onChange={(value) => {
              setSearchQuery(value);
              setCurrentPage(1);
            }}
          />
          <Select
            value={statusFilter}
            onValueChange={(value) => {
              setStatusFilter(value);
              setCurrentPage(1);
            }}
          >
            <SelectTrigger className="w-full sm:w-[160px]" aria-label="Status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any status</SelectItem>
              <SelectItem value="active">Running</SelectItem>
              <SelectItem value="expired">Expired</SelectItem>
              <SelectItem value="upcoming">Upcoming</SelectItem>
              <SelectItem value="inactive">Turned off</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={typeFilter}
            onValueChange={(value) => {
              setTypeFilter(value);
              setCurrentPage(1);
            }}
          >
            <SelectTrigger className="w-full sm:w-[160px]" aria-label="Type">
              <SelectValue placeholder="Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any type</SelectItem>
              <SelectItem value="percentage">Percentage</SelectItem>
              <SelectItem value="fixed">Fixed amount</SelectItem>
            </SelectContent>
          </Select>
        </FilterBar>
        <DataTable
          label="Coupons"
          columns={columns}
          rows={coupons}
          rowKey={(coupon) => coupon._id}
          loading={loading}
          error={error}
          onRetry={reload}
          onRowClick={(coupon) => router.push(`/admin/coupons/${coupon._id}/edit`)}
          empty={
            filtered
              ? { icon: <Ticket />, title: 'No coupons match', description: 'Try another code, or clear the filters.' }
              : {
                  icon: <Ticket />,
                  title: 'No coupons yet',
                  description: 'Create a code for a festival, a first order or a loyal customer.',
                  action: <Button onClick={() => router.push('/admin/coupons/create')}>Create a coupon</Button>,
                }
          }
        />
        <Pagination page={currentPage} totalPages={totalPages} onPage={setCurrentPage} total={loading ? undefined : total} noun={total === 1 ? 'coupon' : 'coupons'} />
      </section>
    </div>
  );
}
