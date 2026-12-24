'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, Pencil, Plus, Power, Search, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FilterBar, PageHeader, Pagination, SearchField, StatusChip, formatDate, humanise, type Tone } from '@/components/admin/kit';
import { DataTable, type Column } from '@/components/admin/data-table';
import { useConfirm } from '@/components/admin/confirm';

interface User {
  _id: string;
  fullName: string;
  email: string;
  phone?: string;
  role: string;
  isActive: boolean;
  isVerified: boolean;
  createdAt: string;
}

interface Stats {
  totalByRole: Array<{ _id: string; count: number }>;
  activeVsInactive: Array<{ _id: boolean; count: number }>;
  verifiedVsUnverified: Array<{ _id: boolean; count: number }>;
}

const ROLE_TONES: Record<string, Tone> = { admin: 'danger', staff: 'info', customer: 'neutral' };

function RoleChip({ role }: Readonly<{ role: string }>) {
  return <StatusChip tone={ROLE_TONES[role] ?? 'neutral'}>{humanise(role)}</StatusChip>;
}

export default function UsersPage() {
  const router = useRouter();
  const confirm = useConfirm();
  const [users, setUsers] = useState<User[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, pages: 0 });
  const [reloadKey, setReloadKey] = useState(0);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setError('');
        const params = new URLSearchParams({ page: page.toString(), limit: '20' });
        if (appliedSearch) params.append('search', appliedSearch);
        if (roleFilter !== 'all') params.append('role', roleFilter);
        if (statusFilter !== 'all') params.append('isActive', statusFilter);
        const response = await axiosInstance.get(`/users?${params}`);
        if (!active) return;
        setUsers(response.data.data.users ?? []);
        setPagination(response.data.data.pagination ?? { total: 0, pages: 0 });
      } catch (err) {
        if (active) setError(errorMessage(err, 'Users could not be loaded'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [page, roleFilter, statusFilter, appliedSearch, reloadKey]);

  useEffect(() => {
    let active = true;
    axiosInstance
      .get('/users/stats')
      .then((response) => active && setStats(response.data.data))
      .catch(() => {
        // The counts are a summary; the list below still works without them
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const handleSearch = () => {
    setPage(1);
    setAppliedSearch(search.trim());
    reload();
  };

  const handleToggleStatus = async (user: User) => {
    try {
      await axiosInstance.patch(`/users/${user._id}/toggle-status`);
      toast.success(user.isActive ? `${user.fullName} deactivated` : `${user.fullName} activated`);
      reload();
    } catch (err) {
      toast.error(errorMessage(err, 'The account could not be changed'));
    }
  };

  const handleDelete = async (user: User) => {
    const ok = await confirm({
      title: `Delete ${user.fullName}?`,
      description: 'The account is removed for good. Their past orders stay on record.',
      confirmLabel: 'Delete user',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await axiosInstance.delete(`/users/${user._id}`);
      toast.success('User deleted');
      reload();
    } catch (err) {
      toast.error(errorMessage(err, 'Error deleting user'));
    }
  };

  const roleCount = (role: string) => stats?.totalByRole.find((r) => r._id === role)?.count ?? 0;
  const activeCount = stats?.activeVsInactive.find((s) => s._id === true)?.count ?? 0;
  const total = stats?.totalByRole.reduce((sum, r) => sum + r.count, 0) ?? 0;

  const columns: Column<User>[] = [
    {
      key: 'user',
      header: 'User',
      primary: true,
      cell: (user) => (
        <div className="min-w-0">
          <p className="truncate font-bold">{user.fullName}</p>
          <p className="truncate text-xs text-ink-muted">{user.email}</p>
        </div>
      ),
    },
    { key: 'contact', header: 'Phone', hideOnMobile: true, cell: (user) => user.phone || <span className="text-ink-muted">None</span> },
    { key: 'role', header: 'Role', cell: (user) => <RoleChip role={user.role} /> },
    { key: 'status', header: 'Status', cell: (user) => <StatusChip tone={user.isActive ? 'success' : 'neutral'}>{user.isActive ? 'Active' : 'Inactive'}</StatusChip> },
    {
      key: 'verified',
      header: 'Email',
      mobileLabel: 'Email',
      cell: (user) => <StatusChip tone={user.isVerified ? 'info' : 'warning'}>{user.isVerified ? 'Verified' : 'Pending'}</StatusChip>,
    },
    { key: 'joined', header: 'Joined', hideOnMobile: true, cell: (user) => <span className="adm-nowrap">{formatDate(user.createdAt)}</span> },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      actions: true,
      align: 'right',
      cell: (user) => (
        <div className="flex items-center justify-end gap-1">
          <Button variant="ghost" size="icon-sm" aria-label={`View ${user.fullName}`} onClick={(e) => { e.stopPropagation(); router.push(`/admin/users/${user._id}`); }}>
            <Eye aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${user.fullName}`} onClick={(e) => { e.stopPropagation(); router.push(`/admin/users/${user._id}/edit`); }}>
            <Pencil aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={user.isActive ? `Deactivate ${user.fullName}` : `Activate ${user.fullName}`}
            onClick={(e) => { e.stopPropagation(); handleToggleStatus(user); }}
          >
            <Power aria-hidden="true" className={user.isActive ? 'text-jade-800' : 'text-ink-muted'} />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-ruby hover:text-ruby"
            aria-label={`Delete ${user.fullName}`}
            onClick={(e) => { e.stopPropagation(); handleDelete(user); }}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Users & Staff"
        description="Admin, staff and customer accounts. Staff can use the panel but not this page or Settings."
        actions={
          <Button asChild>
            <Link href="/admin/users/create">
              <Plus aria-hidden="true" />
              Add user
            </Link>
          </Button>
        }
      />

      <section className="adm-panel mb-5" aria-label="Accounts by role">
        <div className="adm-kpis">
          {[
            { label: 'All accounts', value: total, note: `${activeCount} active` },
            { label: 'Admins', value: roleCount('admin'), note: 'Full access' },
            { label: 'Staff', value: roleCount('staff'), note: 'Panel access' },
            { label: 'Customers', value: roleCount('customer'), note: 'Shop accounts' },
          ].map((kpi) => (
            <div key={kpi.label} className="adm-kpi">
              <p className="adm-kpi-label">{kpi.label}</p>
              {stats ? <p className="adm-kpi-value">{kpi.value}</p> : <span className="adm-skeleton mt-3" style={{ height: 22, width: '40%' }} />}
              <p className="adm-kpi-note">{stats ? kpi.note : '\u00a0'}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="adm-panel">
        <FilterBar>
          <div className="adm-grow flex min-w-0 gap-2">
            <SearchField
              className="min-w-0 flex-1"
              label="Search users"
              placeholder="Search by name, email, or phone..."
              value={search}
              onChange={setSearch}
              onSubmit={handleSearch}
            />
            <Button onClick={handleSearch}>
              <Search aria-hidden="true" className="sm:hidden" />
              <span className="max-sm:sr-only">Search</span>
            </Button>
          </div>
          <Select value={roleFilter} onValueChange={(value) => { setRoleFilter(value); setPage(1); }}>
            <SelectTrigger className="w-full sm:w-[160px]" aria-label="Role">
              <SelectValue placeholder="Role" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All roles</SelectItem>
              <SelectItem value="admin">Admin</SelectItem>
              <SelectItem value="staff">Staff</SelectItem>
              <SelectItem value="customer">Customer</SelectItem>
            </SelectContent>
          </Select>
          <Select value={statusFilter} onValueChange={(value) => { setStatusFilter(value); setPage(1); }}>
            <SelectTrigger className="w-full sm:w-[160px]" aria-label="Status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any status</SelectItem>
              <SelectItem value="true">Active</SelectItem>
              <SelectItem value="false">Inactive</SelectItem>
            </SelectContent>
          </Select>
        </FilterBar>
        <DataTable
          label="Users"
          columns={columns}
          rows={users}
          rowKey={(user) => user._id}
          loading={loading}
          error={error}
          onRetry={reload}
          onRowClick={(user) => router.push(`/admin/users/${user._id}`)}
          empty={
            appliedSearch || roleFilter !== 'all' || statusFilter !== 'all'
              ? { icon: <Users />, title: 'No accounts match', description: 'Try another search, or clear the role and status filters.' }
              : { icon: <Users />, title: 'No accounts yet', description: 'Add staff from here; customers appear when they register.' }
          }
        />
        <Pagination page={page} totalPages={pagination.pages} onPage={setPage} total={loading ? undefined : pagination.total} noun={pagination.total === 1 ? 'account' : 'accounts'} />
      </section>
    </div>
  );
}
