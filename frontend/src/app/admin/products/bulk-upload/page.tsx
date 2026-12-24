'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Download, FileSpreadsheet, Loader2, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { PageHeader, Panel, StatusChip, formatINR } from '@/components/admin/kit';
import { DataTable, type Column } from '@/components/admin/data-table';

interface ParsedProduct {
  name: string;
  description: string;
  price: string;
  stock: string;
  category: string;
  subCategory?: string;
  sku: string;
  weight?: string;
  materials?: string;
  tags?: string;
  discount?: string;
  comparePrice?: string;
  isFeatured?: string;
  isTrending?: string;
  isNewArrival?: string;
  imageUrl?: string;
  specifications?: string;
  [key: string]: string | undefined;
}

interface PreviewRow {
  row: number;
  product: ParsedProduct;
}

interface UploadResult {
  success: Array<{ row: number; name: string; sku: string; id: string }>;
  errors: Array<{ row: number; name: string; errors: string[] }>;
  total: number;
}

/**
 * Rows of a CSV file. Quoted fields may hold commas, line breaks and doubled quotes (a spreadsheet
 * writes descriptions that way); Windows line endings and a leading byte-order mark are handled.
 */
function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const input = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field.trim());
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field.trim());
      field = '';
      if (row.some((value) => value !== '')) rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }
  row.push(field.trim());
  if (row.some((value) => value !== '')) rows.push(row);
  return rows;
}

const REQUIRED = ['name', 'price', 'sku', 'stock', 'category'];

const TEMPLATE = `name,description,price,stock,category,subCategory,sku,weight,materials,tags,discount,comparePrice,isFeatured,isTrending,isNewArrival,imageUrl,specifications
Enamel Segmented Bangle Pastel Garden,"Hand-painted enamel bangle, segment by segment",1200,10,Bangle Bracelets,,BG-PG,25,Brass|Enamel,bangle|festive,0,,false,true,true,https://res.cloudinary.com/your-cloud/image/upload/bangle.jpg,Size:2.4|Finish:Gloss
Daisy Flower Earring,"Light daisy drops, easy to wear every day",550,8,Earrings,,ER-DF,6,Brass|Enamel,earrings|gift,10,,true,false,false,https://res.cloudinary.com/your-cloud/image/upload/daisy.jpg,Closure:Hook`;

export default function BulkUploadPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [parsedData, setParsedData] = useState<ParsedProduct[]>([]);
  const [missingColumns, setMissingColumns] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState<UploadResult | null>(null);
  const [error, setError] = useState('');
  const [dragActive, setDragActive] = useState(false);

  // Everything uploaded: open the products list after a moment, unless the admin moves on first
  useEffect(() => {
    if (!uploadResult || uploadResult.errors.length > 0 || uploadResult.success.length === 0) return;
    const timer = setTimeout(() => router.push('/admin/products'), 3000);
    return () => clearTimeout(timer);
  }, [uploadResult, router]);

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') setDragActive(true);
    else if (e.type === 'dragleave') setDragActive(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files?.[0]) handleFileSelect(e.dataTransfer.files[0]);
  };

  const handleFileSelect = (selectedFile: File) => {
    if (!selectedFile.name.toLowerCase().endsWith('.csv')) {
      setError('Choose a CSV file (in a spreadsheet: File, Download or Save as, CSV).');
      return;
    }
    setFile(selectedFile);
    setError('');
    setUploadResult(null);
    parseCSV(selectedFile);
  };

  const parseCSV = (csvFile: File) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const rows = parseCsvRows(String(event.target?.result ?? ''));
        if (rows.length < 2) {
          setParsedData([]);
          setError('The file has a header row but no products under it.');
          return;
        }
        const headers = rows[0];
        setMissingColumns(REQUIRED.filter((column) => !headers.includes(column)));
        const data = rows.slice(1).map((values) => {
          const product = {} as ParsedProduct;
          headers.forEach((header, index) => {
            product[header] = values[index] ?? '';
          });
          return product;
        });
        setParsedData(data);
      } catch {
        setError('The file could not be read. Check it is a CSV saved from a spreadsheet.');
      }
    };
    reader.onerror = () => setError('The file could not be read. Try choosing it again.');
    reader.readAsText(csvFile);
  };

  const handleUpload = async () => {
    if (parsedData.length === 0) {
      setError('There is nothing to upload yet.');
      return;
    }
    setUploading(true);
    setError('');
    try {
      const response = await axiosInstance.post('/products/bulk-upload', { products: parsedData });
      const result: UploadResult = response.data.data;
      setUploadResult(result);
      if (result.errors.length === 0) toast.success(`${result.success.length} products added`);
      else toast.error(`${result.errors.length} of ${result.total} rows were not added`);
    } catch (err: unknown) {
      setError(errorMessage(err, 'Failed to upload products'));
    } finally {
      setUploading(false);
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob([`${TEMPLATE}\n`], { type: 'text/csv;charset=utf-8' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'product-upload-template.csv';
    a.click();
    window.URL.revokeObjectURL(url);
  };

  const clearData = () => {
    setFile(null);
    setParsedData([]);
    setMissingColumns([]);
    setUploadResult(null);
    setError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const previewColumns: Column<PreviewRow>[] = [
    { key: 'row', header: 'Row', align: 'right', cell: ({ row }) => row, hideOnMobile: true },
    {
      key: 'name',
      header: 'Name',
      primary: true,
      cell: ({ row, product }) => (
        <div className="min-w-0">
          <p className="font-bold">{product.name || <span className="text-ruby">No name</span>}</p>
          <p className="text-xs text-ink-muted md:hidden">Row {row}</p>
        </div>
      ),
    },
    { key: 'sku', header: 'SKU', cell: ({ product }) => product.sku || <span className="text-ruby">Missing</span> },
    {
      key: 'price',
      header: 'Price',
      align: 'right',
      cell: ({ product }) => (Number.isFinite(Number(product.price)) && product.price !== '' ? formatINR(Number(product.price)) : <span className="text-ruby">{product.price || 'Missing'}</span>),
    },
    { key: 'stock', header: 'Stock', align: 'right', cell: ({ product }) => product.stock || <span className="text-ruby">Missing</span> },
    { key: 'category', header: 'Category', cell: ({ product }) => product.category || <span className="text-ruby">Missing</span> },
  ];

  return (
    <div>
      <PageHeader
        title="Bulk upload"
        description="Add many products at once from a CSV file saved from a spreadsheet."
        back={{ href: '/admin/products', label: 'Products' }}
        actions={
          <Button onClick={downloadTemplate} variant="outline">
            <Download aria-hidden="true" />
            Download template
          </Button>
        }
      />

      <div className="grid gap-5">
        {!uploadResult && (
          <div className="grid gap-5 lg:grid-cols-3">
            <Panel title="Choose a file" className="lg:col-span-2">
              <button
                type="button"
                className="adm-drop"
                data-active={dragActive ? 'true' : undefined}
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
              >
                <FileSpreadsheet className="h-8 w-8 text-jade-800" strokeWidth={1.5} aria-hidden="true" />
                <span className="text-sm font-bold text-jade-800">{file ? file.name : 'Choose a CSV file or drop it here'}</span>
                <span className="text-xs">{file ? `${parsedData.length} products found` : 'Use the template so the columns match.'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                aria-label="CSV file of products"
                onChange={(e) => e.target.files?.[0] && handleFileSelect(e.target.files[0])}
                className="sr-only"
                tabIndex={-1}
              />
              {file && (
                <Button onClick={clearData} variant="ghost" size="sm" className="mt-3 text-ruby hover:text-ruby">
                  <Trash2 aria-hidden="true" />
                  Clear file
                </Button>
              )}
              {error && (
                <p className="mt-3 border border-[#e6c3bf] bg-[#f6e3e1] px-4 py-3 text-sm text-ruby" role="alert">
                  {error}
                </p>
              )}
              {missingColumns.length > 0 && (
                <p className="mt-3 border border-[#e7d3a4] bg-[#f7ecd2] px-4 py-3 text-sm text-gilt-800" role="alert">
                  The file has no {missingColumns.join(', ')} column{missingColumns.length > 1 ? 's' : ''}. Every row will be refused without{' '}
                  {missingColumns.length > 1 ? 'them' : 'it'}.
                </p>
              )}
            </Panel>

            <Panel title="Columns">
              <div className="grid gap-3 text-sm">
                <div>
                  <p className="font-bold">Required</p>
                  <ul className="mt-1 grid gap-0.5 text-ink-muted">
                    <li>name</li>
                    <li>price (rupees, GST included)</li>
                    <li>sku (unique)</li>
                    <li>stock (a whole number)</li>
                    <li>category (an existing category&apos;s name)</li>
                  </ul>
                </div>
                <div>
                  <p className="font-bold">Optional</p>
                  <p className="mt-1 text-ink-muted">
                    description, subCategory, weight, materials, tags, discount, comparePrice, isFeatured, isTrending, isNewArrival, imageUrl,
                    specifications. Separate several values with |, e.g. Size:2.4|Finish:Gloss.
                  </p>
                </div>
              </div>
            </Panel>
          </div>
        )}

        {parsedData.length > 0 && !uploadResult && (
          <Panel
            title="Check before uploading"
            description={`${parsedData.length} products${parsedData.length > 20 ? ', the first 20 shown' : ''}`}
            flush
            actions={
              <Button onClick={handleUpload} disabled={uploading}>
                {uploading ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Upload aria-hidden="true" />}
                {uploading ? 'Uploading…' : `Upload ${parsedData.length} products`}
              </Button>
            }
          >
            <DataTable
              label="Products in the file"
              columns={previewColumns}
              rows={parsedData.slice(0, 20).map((product, index) => ({ row: index + 1, product }))}
              rowKey={({ row }) => String(row)}
              empty={{ title: 'No products in the file' }}
            />
          </Panel>
        )}

        {uploadResult && (
          <>
            <section className="adm-panel" aria-label="Upload result">
              <div className="adm-kpis">
                <div className="adm-kpi">
                  <p className="adm-kpi-label">Rows read</p>
                  <p className="adm-kpi-value">{uploadResult.total}</p>
                </div>
                <div className="adm-kpi">
                  <p className="adm-kpi-label">Added</p>
                  <p className="adm-kpi-value">{uploadResult.success.length}</p>
                </div>
                <div className="adm-kpi">
                  <p className="adm-kpi-label">Not added</p>
                  <p className={`adm-kpi-value ${uploadResult.errors.length > 0 ? 'text-ruby' : ''}`}>{uploadResult.errors.length}</p>
                </div>
                <div className="adm-kpi">
                  <p className="adm-kpi-label">Next</p>
                  <p className="adm-kpi-note mt-2">
                    {uploadResult.errors.length === 0 && uploadResult.success.length > 0 ? 'Opening the products list…' : 'Fix the rows below and upload them again.'}
                  </p>
                </div>
              </div>
            </section>

            {uploadResult.errors.length > 0 && (
              <Panel title={`Not added (${uploadResult.errors.length})`} flush>
                <ul className="max-h-[28rem] overflow-y-auto">
                  {uploadResult.errors.map((item, index) => (
                    <li key={`${item.row}-${index}`} className="adm-card-row">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-bold">{item.name || 'Unnamed row'}</p>
                        <StatusChip tone="danger">Row {item.row}</StatusChip>
                      </div>
                      <ul className="mt-1 grid gap-0.5 text-sm text-ruby">
                        {item.errors.map((message, idx) => (
                          <li key={idx}>{message}</li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}

            {uploadResult.success.length > 0 && (
              <Panel title={`Added (${uploadResult.success.length})`} flush>
                <ul className="max-h-72 overflow-y-auto">
                  {uploadResult.success.map((item, index) => (
                    <li key={`${item.id}-${index}`} className="adm-card-row flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold">{item.name}</p>
                        <p className="text-xs text-ink-muted">SKU {item.sku}</p>
                      </div>
                      <StatusChip tone="success">Row {item.row}</StatusChip>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}

            <div className="flex flex-wrap gap-2">
              {uploadResult.success.length > 0 && (
                <Button asChild>
                  <Link href="/admin/products">View products</Link>
                </Button>
              )}
              <Button onClick={clearData} variant="outline">
                Upload another file
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
