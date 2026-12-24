'use client';

import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { PageHeader } from '@/components/admin/kit';
import { EMPTY_PRODUCT, ProductForm } from '@/components/admin/product-form';

export default function NewProductPage() {
  const router = useRouter();
  return (
    <div>
      <PageHeader
        title="Add product"
        description="A new piece for the catalogue. It shows in the shop as soon as it is created."
        back={{ href: '/admin/products', label: 'Products' }}
      />
      <ProductForm
        mode="create"
        initial={EMPTY_PRODUCT}
        onSubmit={async (payload) => {
          await axiosInstance.post('/products', payload);
          toast.success('Product created');
          router.push('/admin/products');
        }}
      />
    </div>
  );
}
