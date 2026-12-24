'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Pencil, ShoppingCart } from 'lucide-react';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import {
  EmptyState,
  ErrorState,
  OrderStatusChip,
  PageHeader,
  PageSkeleton,
  Panel,
  StatusChip,
  formatDate,
  formatINR,
  humanise,
  type Tone,
} from '@/components/admin/kit';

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
  totalOrders: number;
  totalSpent: number;
  completedOrders: number;
}

interface Order {
  _id: string;
  orderNumber: string;
  totalAmount: number;
  orderStatus?: string;
  status?: string;
  createdAt: string;
}

const ROLE_TONES: Record<string, Tone> = { admin: 'danger', staff: 'info', customer: 'neutral' };

export default function UserDetailPage() {
  const params = useParams();
  const userId = params.id as string;

  const [user, setUser] = useState<User | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [recentOrders, setRecentOrders] = useState<Order[]>([]);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    axiosInstance
      .get(`/users/${userId}`)
      .then((response) => {
        if (!active) return;
        setUser(response.data.data.user);
        setStats(response.data.data.stats);
        setRecentOrders(response.data.data.recentOrders ?? []);
      })
      .catch((err) => active && setError(errorMessage(err, 'The user could not be loaded')));
    return () => {
      active = false;
    };
  }, [userId, reloadKey]);

  if (error) {
    return (
      <div>
        <PageHeader title="User" back={{ href: '/admin/users', label: 'Users & Staff' }} />
        <Panel>
          <ErrorState message={error} onRetry={() => {
              setError('');
              setReloadKey((key) => key + 1);
            }} />
        </Panel>
      </div>
    );
  }
  if (!user) return <PageSkeleton label="Loading the user" />;

  const isCustomer = user.role === 'customer';

  return (
    <div>
      <PageHeader
        title={user.fullName}
        description={user.email}
        back={{ href: '/admin/users', label: 'Users & Staff' }}
        actions={
          <Button asChild>
            <Link href={`/admin/users/${userId}/edit`}>
              <Pencil aria-hidden="true" />
              Edit user
            </Link>
          </Button>
        }
      />

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="grid content-start gap-5 lg:col-span-2">
          <Panel title="Account">
            <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="adm-help">Email</dt>
                <dd className="font-bold [overflow-wrap:anywhere]">{user.email}</dd>
              </div>
              <div>
                <dt className="adm-help">Phone</dt>
                <dd className="font-bold">{user.phone || <span className="font-normal text-ink-muted">Not given</span>}</dd>
              </div>
              <div>
                <dt className="adm-help">Role</dt>
                <dd className="mt-1">
                  <StatusChip tone={ROLE_TONES[user.role] ?? 'neutral'}>{humanise(user.role)}</StatusChip>
                </dd>
              </div>
              <div>
                <dt className="adm-help">Member since</dt>
                <dd className="font-bold">{formatDate(user.createdAt)}</dd>
              </div>
              <div>
                <dt className="adm-help">Sign-in</dt>
                <dd className="mt-1">
                  <StatusChip tone={user.isActive ? 'success' : 'neutral'}>{user.isActive ? 'Active' : 'Inactive'}</StatusChip>
                </dd>
              </div>
              <div>
                <dt className="adm-help">Email address</dt>
                <dd className="mt-1">
                  <StatusChip tone={user.isVerified ? 'info' : 'warning'}>{user.isVerified ? 'Verified' : 'Pending'}</StatusChip>
                </dd>
              </div>
            </dl>
          </Panel>

          {isCustomer && (
            <Panel title="Recent orders" flush>
              {recentOrders.length === 0 ? (
                <EmptyState icon={<ShoppingCart />} title="No orders yet" description="Orders this customer places will be listed here." />
              ) : (
                <ul>
                  {recentOrders.map((order) => (
                    <li key={order._id}>
                      <Link href={`/admin/orders/${order._id}`} className="adm-card-row flex flex-wrap items-center justify-between gap-3 no-underline hover:bg-[var(--adm-hover)]">
                        <span className="min-w-0">
                          <span className="block font-bold text-jade-800">{order.orderNumber}</span>
                          <span className="block text-xs text-ink-muted">{formatDate(order.createdAt)}</span>
                        </span>
                        <span className="flex items-center gap-3">
                          <OrderStatusChip status={order.orderStatus ?? order.status} />
                          <span className="adm-num font-bold">{formatINR(order.totalAmount)}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </div>

        {isCustomer && stats && (
          <Panel title="Orders" className="self-start">
            <dl className="grid gap-4">
              <div>
                <dt className="adm-kpi-label">Total orders</dt>
                <dd className="adm-kpi-value">{stats.totalOrders}</dd>
              </div>
              <div>
                <dt className="adm-kpi-label">Completed</dt>
                <dd className="adm-kpi-value">{stats.completedOrders}</dd>
              </div>
              <div>
                <dt className="adm-kpi-label">Total spent</dt>
                <dd className="adm-kpi-value">{formatINR(stats.totalSpent)}</dd>
              </div>
            </dl>
          </Panel>
        )}
      </div>
    </div>
  );
}
