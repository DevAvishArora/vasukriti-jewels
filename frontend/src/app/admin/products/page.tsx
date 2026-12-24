'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Package, Pencil, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { loaderFor } from '@/lib/image-loader';
import { Button } from '@/components/ui/button';
import { ActiveChip, FilterBar, PageHeader, Pagination, SearchField, StockChip, formatINR } from '@/components/admin/kit';
import { DataTable, type Column } from '@/components/admin/data-table';
import { useConfirm } from '@/components/admin/confirm';

interface Product {
  _id: string;
  name: string;
  slug: string;
  sku?: string;
  price: number;
  stock: number;
  category: { name: string } | null;
  images: Array<{ url: string; alt: string }>;
  isActive: boolean;
}

export default function ProductsListPage() {
  const router = useRouter();
  const confirm = useConfirm();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalProducts, setTotalProducts] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);

  // Every product, inactive (deleted) ones included, 100 per page, searched by the API
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({
      includeInactive: 'true',
      limit: '100',
      page: String(page),
      sort: '-createdAt',
    });
    if (searchQuery.trim()) params.set('search', searchQuery.trim());
    const timer = setTimeout(async () => {
      try {
        setLoading(true);
        setError('');
        const response = await axiosInstance.get(`/products?${params}`);
        if (!active) return;
        const data = response.data.data;
        setProducts(data.products || []);
        setTotalPages(data.pagination?.totalPages || 1);
        setTotalProducts(data.pagination?.totalProducts ?? data.products?.length ?? 0);
      } catch (err) {
        if (active) setError(errorMessage(err, 'Products could not be loaded'));
      } finally {
        if (active) setLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [page, searchQuery, reloadKey]);

  const fetchProducts = () => setReloadKey((key) => key + 1);

  const handleDelete = async (product: Product) => {
    const ok = await confirm({
      title: `Deactivate ${product.name}?`,
      description: 'It will be hidden from the shop and can be re-activated here.',
      confirmLabel: 'Deactivate',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await axiosInstance.delete(`/products/${product._id}`);
      toast.success('Product deactivated');
      fetchProducts();
    } catch (err) {
      toast.error(errorMessage(err, 'The product could not be deactivated'));
    }
  };

  const handleReactivate = async (id: string) => {
    try {
      await axiosInstance.put(`/products/${id}`, { isActive: true });
      toast.success('Product re-activated');
      fetchProducts();
    } catch (err) {
      toast.error(errorMessage(err, 'The product could not be re-activated'));
    }
  };

  const columns: Column<Product>[] = [
    {
      key: 'product',
      header: 'Product',
      primary: true,
      cell: (product) => (
        <div className="flex min-w-[220px] items-center gap-3">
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
          <div className="min-w-0">
            <p className="truncate font-bold">{product.name}</p>
            <p className="truncate text-xs text-ink-muted">{product.sku || product.slug}</p>
          </div>
        </div>
      ),
    },
    { key: 'category', header: 'Category', cell: (product) => product.category?.name || <span className="text-ink-muted">None</span> },
    { key: 'price', header: 'Price', align: 'right', cell: (product) => formatINR(product.price) },
    { key: 'stock', header: 'Stock', cell: (product) => <StockChip stock={product.stock} /> },
    { key: 'status', header: 'Status', cell: (product) => <ActiveChip active={product.isActive} /> },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      actions: true,
      align: 'right',
      cell: (product) => (
        <div className="flex items-center justify-end gap-1">
          <Button variant="ghost" size="sm" aria-label={`Edit ${product.name}`} onClick={(e) => { e.stopPropagation(); router.push(`/admin/products/${product._id}`); }}>
            <Pencil aria-hidden="true" />
            <span className="md:sr-only">Edit</span>
          </Button>
          {product.isActive ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-ruby hover:text-ruby"
              aria-label={`Deactivate ${product.name}`}
              onClick={(e) => { e.stopPropagation(); handleDelete(product); }}
            >
              <Trash2 aria-hidden="true" />
              <span className="md:sr-only">Deactivate</span>
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); handleReactivate(product._id); }}>
              <RotateCcw aria-hidden="true" />
              Re-activate
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Products"
        description="Every piece in the catalogue, including deactivated ones. Prices include GST."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/admin/products/bulk-upload">
                <Upload aria-hidden="true" />
                Bulk upload
              </Link>
            </Button>
            <Button asChild>
              <Link href="/admin/products/new">
                <Plus aria-hidden="true" />
                Add product
              </Link>
            </Button>
          </>
        }
      />

      <section className="adm-panel">
        <FilterBar>
          <SearchField
            className="adm-grow sm:max-w-sm"
            label="Search products"
            placeholder="Search products..."
            value={searchQuery}
            onChange={(value) => {
              setSearchQuery(value);
              setPage(1);
            }}
          />
        </FilterBar>
        <DataTable
          label="Products"
          columns={columns}
          rows={products}
          rowKey={(product) => product._id}
          loading={loading}
          error={error}
          onRetry={fetchProducts}
          onRowClick={(product) => router.push(`/admin/products/${product._id}`)}
          empty={
            searchQuery.trim()
              ? { icon: <Package />, title: 'No products match', description: `Nothing matches “${searchQuery.trim()}”. Try a shorter word or the SKU.` }
              : {
                  icon: <Package />,
                  title: 'No products yet',
                  description: 'Add the first piece, or upload several at once from a spreadsheet.',
                  action: (
                    <Button asChild>
                      <Link href="/admin/products/new">Add product</Link>
                    </Button>
                  ),
                }
          }
        />
        <Pagination page={page} totalPages={totalPages} onPage={setPage} total={loading ? undefined : totalProducts} noun={totalProducts === 1 ? 'product' : 'products'} />
      </section>
    </div>
  );
}
