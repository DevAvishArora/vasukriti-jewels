'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios';
import { errorMessage } from '@/lib/api-error';
import { ErrorState, PageHeader, PageSkeleton, Panel } from '@/components/admin/kit';
import { CouponForm, toLocalInput, type CouponFormValues } from '../../_components/coupon-form';

interface Coupon {
  code: string;
  description?: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  minimumOrderValue?: number;
  maximumDiscount?: number | null;
  validFrom: string;
  validUntil: string;
  usageLimit?: number | null;
  usageLimitPerUser?: number | null;
  isActive: boolean;
}

function toFormValues(coupon: Coupon): CouponFormValues {
  return {
    code: coupon.code,
    description: coupon.description || '',
    discountType: coupon.discountType,
    discountValue: String(coupon.discountValue ?? ''),
    minimumOrderValue: coupon.minimumOrderValue ? String(coupon.minimumOrderValue) : '',
    maximumDiscount: coupon.maximumDiscount ? String(coupon.maximumDiscount) : '',
    validFrom: toLocalInput(coupon.validFrom),
    validUntil: toLocalInput(coupon.validUntil),
    usageLimit: coupon.usageLimit ? String(coupon.usageLimit) : '',
    usageLimitPerUser: coupon.usageLimitPerUser ? String(coupon.usageLimitPerUser) : '',
    isActive: coupon.isActive,
  };
}

export default function EditCouponPage() {
  const router = useRouter();
  const params = useParams();
  const couponId = params.id as string;
  const [coupon, setCoupon] = useState<Coupon | null>(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    axiosInstance
      .get(`/coupons/${couponId}`)
      .then((response) => active && setCoupon(response.data.data))
      .catch((err) => active && setError(errorMessage(err, 'The coupon could not be loaded')));
    return () => {
      active = false;
    };
  }, [couponId, reloadKey]);

  if (error) {
    return (
      <div>
        <PageHeader title="Edit coupon" back={{ href: '/admin/coupons', label: 'Coupons' }} />
        <Panel>
          <ErrorState
            message={error}
            onRetry={() => {
              setError('');
              setReloadKey((key) => key + 1);
            }}
          />
        </Panel>
      </div>
    );
  }

  if (!coupon) return <PageSkeleton label="Loading the coupon" />;

  return (
    <div>
      <PageHeader title={`Edit ${coupon.code}`} description="Changes apply to the next order that uses the code." back={{ href: '/admin/coupons', label: 'Coupons' }} />
      <CouponForm
        key={couponId}
        mode="edit"
        initial={toFormValues(coupon)}
        onSubmit={async (payload) => {
          await axiosInstance.put(`/coupons/${couponId}`, payload);
          toast.success('Coupon saved');
          router.push('/admin/coupons');
        }}
      />
    </div>
  );
}
