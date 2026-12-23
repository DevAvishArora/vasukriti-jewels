'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import axiosInstance from '@/lib/axios-instance';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Plus, Search, Edit, Trash2, Package, Upload, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { errorMessage } from '@/lib/api-error';
import { ResponsiveTable, type Column } from '@/components/ui/responsive-table';

interface Product {
  _id: string;
  name: string;
  slug: string;
  price: number;
  stock: number;
  category: {
    name: string;
  } | null;
  images: Array<{ url: string; alt: string }>;
  isActive: boolean;
}

export default function ProductsListPage() {
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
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
        const response = await axiosInstance.get(`/products?${params}`);
        if (!active) return;
        const data = response.data.data;
        setProducts(data.products || []);
        setTotalPages(data.pagination?.totalPages || 1);
        setTotalProducts(data.pagination?.totalProducts ?? data.products?.length ?? 0);
      } catch (error) {
        if (active) toast.error(errorMessage(error, 'Products could not be loaded'));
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

  const handleDelete = async (id: string) => {
    if (!confirm('Deactivate this product? It will be hidden from the shop and can be re-activated here.')) return;

    try {
      await axiosInstance.delete(`/products/${id}`);
      toast.success('Product deactivated');
      fetchProducts();
    } catch (error) {
      toast.error(errorMessage(error, 'The product could not be deactivated'));
    }
  };

  const handleReactivate = async (id: string) => {
    try {
      await axiosInstance.put(`/products/${id}`, { isActive: true });
      toast.success('Product re-activated');
      fetchProducts();
    } catch (error) {
      toast.error(errorMessage(error, 'The product could not be re-activated'));
    }
  };

  const filteredProducts = products;

  // Define columns for the responsive table
  const columns: Column<Product>[] = [
    {
      key: 'product',
      label: 'Product',
      mobileLabel: 'Product',
      render: (product) => (
        <div className="flex items-center gap-3 min-w-[200px]">
          {product.images?.[0]?.url ? (
            <Image
              src={product.images[0].url}
              alt={product.images[0].alt || product.name}
              width={48}
              height={48}
              className="object-cover rounded flex-shrink-0"
            />
          ) : (
            <div className="w-12 h-12 bg-gray-200 rounded flex items-center justify-center flex-shrink-0">
              <Package className="h-6 w-6 text-gray-400" />
            </div>
          )}
          <div className="min-w-0">
            <p className="font-medium truncate">{product.name}</p>
            <p className="text-sm text-gray-500 truncate">{product.slug}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'category',
      label: 'Category',
      mobileLabel: 'Category',
      hideOnMobile: true,
      render: (product) => product.category?.name || 'N/A',
    },
    {
      key: 'price',
      label: 'Price',
      mobileLabel: 'Price',
      render: (product) => `₹${product.price?.toLocaleString() || 0}`,
    },
    {
      key: 'stock',
      label: 'Stock',
      mobileLabel: 'Stock',
      render: (product) => (
        <Badge variant={product.stock > 10 ? 'default' : 'destructive'}>
          {product.stock || 0}
        </Badge>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      mobileLabel: 'Status',
      render: (product) => (
        <Badge variant={product.isActive ? 'default' : 'secondary'}>
          {product.isActive ? 'Active' : 'Inactive'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      mobileLabel: 'Actions',
      className: 'text-right',
      render: (product) => (
        <div className="flex items-center justify-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Edit ${product.name}`}
            onClick={(e) => {
              e.stopPropagation();
              router.push(`/admin/products/${product._id}`);
            }}
          >
            <Edit className="h-4 w-4" />
          </Button>
          {product.isActive ? (
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Deactivate ${product.name}`}
              onClick={(e) => {
                e.stopPropagation();
                handleDelete(product._id);
              }}
            >
              <Trash2 className="h-4 w-4 text-red-600" />
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                handleReactivate(product._id);
              }}
            >
              <RotateCcw className="h-4 w-4 mr-1" />
              Re-activate
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 truncate">Products</h1>
            <p className="text-sm text-gray-500 mt-1">Manage your product catalog</p>
          </div>
          <div className="flex gap-2 sm:gap-3 flex-shrink-0">
            <Link href="/admin/products/bulk-upload" className="flex-1 sm:flex-initial">
              <Button variant="outline" className="w-full sm:w-auto border-red-700 text-red-700 hover:bg-red-50 text-xs sm:text-sm">
                <Upload className="h-4 w-4 sm:mr-2" />
                <span className="hidden sm:inline">Bulk Upload</span>
              </Button>
            </Link>
            <Link href="/admin/products/new" className="flex-1 sm:flex-initial">
              <Button className="w-full sm:w-auto bg-gradient-to-r from-red-700 to-red-800 hover:from-red-800 hover:to-red-900 text-xs sm:text-sm">
                <Plus className="h-4 w-4 sm:mr-2" />
                <span className="hidden sm:inline">Add Product</span>
              </Button>
            </Link>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <Card>
        <CardHeader className="px-4 sm:px-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <CardTitle>All Products ({totalProducts})</CardTitle>
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
              <Input
                placeholder="Search products..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                className="pl-10"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="px-0 sm:px-6">
          <ResponsiveTable
            data={filteredProducts}
            columns={columns}
            keyExtractor={(product) => product._id}
            loading={loading}
            loadingMessage="Loading products..."
            emptyMessage="No products found"
            mobileCardView={true}
          />
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-4 py-4 text-sm">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <span>
                Page {page} of {totalPages}
              </span>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
