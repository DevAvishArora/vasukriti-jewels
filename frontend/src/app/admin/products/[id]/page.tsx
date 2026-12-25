'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { ErrorState, PageHeader, PageSkeleton, Panel } from '@/components/admin/kit';
import { ProductForm, type ProductFormValues, type ProductImage } from '@/components/admin/product-form';

interface Product {
  _id: string;
  name: string;
  slug?: string;
  description: string;
  price: number;
  discount?: number;
  category: string | { _id: string; name: string } | null;
  materials?: string;
  purity?: string;
  weight?: number;
  dimensions?: { length?: number | null; width?: number | null; height?: number | null } | null;
  stock: number;
  sku: string;
  images: ProductImage[];
  tags?: string[];
  specifications?: { label: string; value: string }[];
  precautions?: string;
  isActive: boolean;
}

function toFormValues(product: Product): ProductFormValues {
  const categoryId = typeof product.category === 'string' ? product.category : product.category?._id ?? '';
  return {
    name: product.name,
    description: product.description ?? '',
    price: String(product.price ?? ''),
    discount: product.discount ? String(product.discount) : '',
    category: categoryId,
    material: product.materials || '',
    purity: product.purity || '',
    weight: product.weight?.toString() || '',
    lengthCm: product.dimensions?.length ? String(product.dimensions.length) : '',
    breadthCm: product.dimensions?.width ? String(product.dimensions.width) : '',
    heightCm: product.dimensions?.height ? String(product.dimensions.height) : '',
    stockQuantity: String(product.stock ?? 0),
    sku: product.sku ?? '',
    images: product.images ?? [],
    tags: (product.tags ?? []).join(', '),
    specifications: product.specifications ?? [],
    precautions: product.precautions || '',
    isActive: product.isActive,
  };
}

export default function EditProductPage() {
  const router = useRouter();
  const params = useParams();
  const productId = params.id as string;
  const [product, setProduct] = useState<Product | null>(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    axiosInstance
      .get(`/products/${productId}`)
      .then((response) => active && setProduct(response.data.data.product))
      .catch((err) => active && setError(errorMessage(err, 'The product could not be loaded')));
    return () => {
      active = false;
    };
  }, [productId, reloadKey]);

  if (error) {
    return (
      <div>
        <PageHeader title="Edit product" back={{ href: '/admin/products', label: 'Products' }} />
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

  if (!product) return <PageSkeleton label="Loading the product" />;

  return (
    <div>
      <PageHeader
        title={product.name}
        description="Changes show in the shop as soon as they are saved."
        back={{ href: '/admin/products', label: 'Products' }}
        actions={
          product.slug && product.isActive ? (
            <Button variant="outline" asChild>
              <Link href={`/products/${product.slug}`} target="_blank" rel="noopener">
                <ExternalLink aria-hidden="true" />
                View in shop
              </Link>
            </Button>
          ) : undefined
        }
      />
      <ProductForm
        key={product._id}
        mode="edit"
        initial={toFormValues(product)}
        onSubmit={async (payload) => {
          await axiosInstance.put(`/products/${productId}`, payload);
          toast.success('Product saved');
          router.push('/admin/products');
        }}
      />
    </div>
  );
}
