'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { Download, Loader2, Package, PackageSearch, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { loaderFor } from '@/lib/image-loader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FilterBar, PageHeader, Pagination, SearchField, StockChip, formatINR } from '@/components/admin/kit';
import { DataTable, type Column } from '@/components/admin/data-table';

interface Product {
  _id: string;
  name: string;
  sku: string;
  stock: number;
  price: number;
  images?: Array<{ url: string; alt: string }>;
  category?: { name: string };
}

interface Stats {
  totalProducts: number;
  lowStock: number;
  outOfStock: number;
  totalValue: number;
}

/** The inventory API counts 10 or fewer as low stock. */
const LOW_STOCK = 10;

/** One CSV cell: quoted when it holds a comma, quote or line break (a product name can). */
function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export default function InventoryPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, pages: 0 });
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState(false);

  // Update stock dialog
  const [updateDialog, setUpdateDialog] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [newStock, setNewStock] = useState('');
  const [stockError, setStockError] = useState('');
  const [reason, setReason] = useState('');
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setError('');
        const params = new URLSearchParams({ page: page.toString(), limit: '20', sortBy: 'stock', order: 'asc' });
        if (search.trim()) params.append('search', search.trim());
        if (stockFilter !== 'all') params.append('stockStatus', stockFilter);
        const response = await axiosInstance.get(`/inventory?${params}`);
        if (!active) return;
        setProducts(response.data.data.products);
        setStats(response.data.data.stats);
        setPagination(response.data.data.pagination ?? { total: 0, pages: 0 });
      } catch (err) {
        if (active) setError(errorMessage(err, 'The inventory could not be loaded'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // The search runs on Search or Enter, not on every key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, stockFilter, reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);

  const handleSearch = () => {
    setPage(1);
    reload();
  };

  const openUpdateDialog = (product: Product) => {
    setSelectedProduct(product);
    setNewStock(product.stock.toString());
    setStockError('');
    setReason('');
    setUpdateDialog(true);
  };

  const handleUpdateStock = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!selectedProduct) return;
    const stock = Number(newStock);
    if (newStock.trim() === '' || !Number.isInteger(stock) || stock < 0) {
      setStockError('Enter a whole number, 0 or more.');
      return;
    }
    try {
      setUpdating(true);
      await axiosInstance.put(`/inventory/${selectedProduct._id}/stock`, { stock, reason });
      toast.success(`Stock of ${selectedProduct.name} set to ${stock}`);
      setUpdateDialog(false);
      reload();
    } catch (err) {
      toast.error(errorMessage(err, 'The stock could not be updated'));
    } finally {
      setUpdating(false);
    }
  };

  const handleExport = async () => {
    try {
      setExporting(true);
      const response = await axiosInstance.get('/inventory/export');
      const data: Record<string, unknown>[] = response.data.data ?? [];
      if (data.length === 0) {
        toast.error('There are no products to export');
        return;
      }
      const headers = Object.keys(data[0]);
      const lines = [headers.map(csvCell).join(','), ...data.map((row) => headers.map((key) => csvCell(row[key])).join(','))];
      const blob = new Blob([`${lines.join('\n')}\n`], { type: 'text/csv;charset=utf-8' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `inventory-${new Date().toISOString().split('T')[0]}.csv`;
      a.click();
      window.URL.revokeObjectURL(url);
      toast.success(`${data.length} products exported`);
    } catch (err) {
      toast.error(errorMessage(err, 'The inventory could not be exported'));
    } finally {
      setExporting(false);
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
            <Image src={product.images[0].url} loader={loaderFor(product.images[0].url)} alt="" width={44} height={44} className="adm-thumb" />
          ) : (
            <span className="adm-thumb adm-thumb-empty">
              <Package className="h-5 w-5" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate font-bold">{product.name}</p>
            <p className="truncate text-xs text-ink-muted">{product.sku}</p>
          </div>
        </div>
      ),
    },
    { key: 'category', header: 'Category', hideOnMobile: true, cell: (product) => product.category?.name || '—' },
    { key: 'price', header: 'Price', align: 'right', cell: (product) => formatINR(product.price) },
    { key: 'stock', header: 'Stock', align: 'right', cell: (product) => <span className="font-bold">{product.stock}</span> },
    { key: 'status', header: 'Status', cell: (product) => <StockChip stock={product.stock} lowAt={LOW_STOCK} /> },
    { key: 'value', header: 'Value', align: 'right', hideOnMobile: true, cell: (product) => formatINR(product.price * product.stock) },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      actions: true,
      align: 'right',
      cell: (product) => (
        <Button variant="outline" size="sm" aria-label={`Update stock of ${product.name}`} onClick={() => openUpdateDialog(product)}>
          <Pencil aria-hidden="true" />
          Stock
        </Button>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Inventory"
        description="Stock levels across the catalogue, lowest first. 10 or fewer counts as low."
        actions={
          <Button onClick={handleExport} variant="outline" disabled={exporting}>
            {exporting ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Download aria-hidden="true" />}
            Export CSV
          </Button>
        }
      />

      <section className="adm-panel mb-5" aria-label="Stock summary">
        <div className="adm-kpis">
          {[
            { label: 'Total products', value: stats ? String(stats.totalProducts) : null, note: 'In the catalogue' },
            { label: 'Low stock', value: stats ? String(stats.lowStock) : null, note: `1 to ${LOW_STOCK} left` },
            { label: 'Out of stock', value: stats ? String(stats.outOfStock) : null, note: 'None left' },
            { label: 'Inventory value', value: stats ? formatINR(stats.totalValue) : null, note: 'At selling price' },
          ].map((kpi) => (
            <div key={kpi.label} className="adm-kpi">
              <p className="adm-kpi-label">{kpi.label}</p>
              {kpi.value === null ? (
                <span className="adm-skeleton mt-3" style={{ height: 24, width: '50%' }} />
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
          <div className="adm-grow flex min-w-0 gap-2">
            <SearchField
              className="min-w-0 flex-1"
              label="Search by product name or SKU"
              placeholder="Search by product name or SKU..."
              value={search}
              onChange={setSearch}
              onSubmit={handleSearch}
            />
            <Button onClick={handleSearch}>Search</Button>
          </div>
          <Select
            value={stockFilter}
            onValueChange={(value) => {
              setStockFilter(value);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-full sm:w-[180px]" aria-label="Stock status">
              <SelectValue placeholder="Stock status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All products</SelectItem>
              <SelectItem value="low">Low stock</SelectItem>
              <SelectItem value="out">Out of stock</SelectItem>
              <SelectItem value="in">In stock</SelectItem>
            </SelectContent>
          </Select>
        </FilterBar>
        <DataTable
          label="Inventory"
          columns={columns}
          rows={products}
          rowKey={(product) => product._id}
          loading={loading}
          error={error}
          onRetry={reload}
          empty={
            search.trim() || stockFilter !== 'all'
              ? { icon: <PackageSearch />, title: 'No products match', description: 'Try another search, or show all products.' }
              : { icon: <Package />, title: 'No products yet', description: 'Products you add appear here with their stock.' }
          }
        />
        <Pagination page={page} totalPages={pagination.pages} onPage={setPage} total={loading ? undefined : pagination.total} noun="products" />
      </section>

      <Dialog open={updateDialog} onOpenChange={setUpdateDialog}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleUpdateStock} noValidate className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Update stock</DialogTitle>
              <DialogDescription>
                {selectedProduct?.name}: <span className="adm-num font-bold">{selectedProduct?.stock}</span> in stock now.
              </DialogDescription>
            </DialogHeader>
            <Field label="New Stock Quantity" htmlFor="newStock" required error={stockError || undefined}>
              <Input
                id="newStock"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                value={newStock}
                onChange={(e) => {
                  setNewStock(e.target.value);
                  setStockError('');
                }}
                aria-invalid={stockError ? true : undefined}
              />
            </Field>
            <Field label="Reason" htmlFor="reason" help="Optional, e.g. restock or damaged.">
              <Input id="reason" placeholder="e.g. Restock" value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <DialogFooter className="gap-2 sm:gap-2">
              <Button type="button" variant="outline" onClick={() => setUpdateDialog(false)} disabled={updating}>
                Cancel
              </Button>
              <Button type="submit" disabled={updating}>
                {updating && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                Update Stock
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
