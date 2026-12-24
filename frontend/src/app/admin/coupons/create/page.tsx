'use client';

import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios';
import { PageHeader } from '@/components/admin/kit';
import { CouponForm, EMPTY_COUPON } from '../_components/coupon-form';

export default function CreateCouponPage() {
  const router = useRouter();
  return (
    <div>
      <PageHeader title="Create coupon" description="A new code for customers to enter at checkout." back={{ href: '/admin/coupons', label: 'Coupons' }} />
      <CouponForm
        mode="create"
        initial={EMPTY_COUPON}
        onSubmit={async (payload) => {
          await axiosInstance.post('/coupons', payload);
          toast.success('Coupon created');
          router.push('/admin/coupons');
        }}
      />
    </div>
  );
}
