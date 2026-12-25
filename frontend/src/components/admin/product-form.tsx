'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage, fieldErrors } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ImageUpload } from './ImageUpload';
import { Field, FormSection, SaveBar, formatINR } from './kit';

interface Category {
  _id: string;
  name: string;
}

export interface ProductImage {
  url: string;
  alt?: string;
  isPrimary?: boolean;
  publicId?: string;
}

export interface ProductFormValues {
  name: string;
  description: string;
  price: string;
  discount: string;
  category: string;
  material: string;
  purity: string;
  weight: string;
  /** Parcel size in cm, for Shiprocket (all three, or none: the Settings box is used) */
  lengthCm: string;
  breadthCm: string;
  heightCm: string;
  stockQuantity: string;
  sku: string;
  images: ProductImage[];
  tags: string;
  specifications: { label: string; value: string }[];
  precautions: string;
  isActive: boolean;
}

export const EMPTY_PRODUCT: ProductFormValues = {
  name: '',
  description: '',
  price: '',
  discount: '',
  category: '',
  material: '',
  purity: '',
  weight: '',
  lengthCm: '',
  breadthCm: '',
  heightCm: '',
  stockQuantity: '',
  sku: '',
  images: [],
  tags: '',
  specifications: [],
  precautions: '',
  isActive: true,
};

type Errors = Partial<Record<keyof ProductFormValues, string>>;

/** The checks the browser makes before anything is sent; the API checks again. */
function validate(values: ProductFormValues): Errors {
  const errors: Errors = {};
  if (!values.name.trim()) errors.name = 'Enter the product name.';
  if (!values.description.trim()) errors.description = 'Describe the piece.';
  if (!values.category) errors.category = 'Choose a category.';
  if (!values.sku.trim()) errors.sku = 'Enter a SKU, for example BG-PG.';
  const price = Number(values.price);
  if (values.price.trim() === '' || !Number.isFinite(price)) errors.price = 'Enter the price in rupees.';
  else if (price <= 0) errors.price = 'The price must be more than ₹0.';
  if (values.discount.trim() !== '') {
    const discount = Number(values.discount);
    if (!Number.isFinite(discount) || discount < 0 || discount > 100) errors.discount = 'A discount is between 0 and 100%.';
  }
  const stock = Number(values.stockQuantity);
  if (values.stockQuantity.trim() === '' || !Number.isInteger(stock) || stock < 0) errors.stockQuantity = 'Enter how many are in stock (0 or more, whole numbers).';
  if (values.weight.trim() !== '' && !(Number(values.weight) > 0)) errors.weight = 'The weight must be more than 0 grams.';
  const sides = (['lengthCm', 'breadthCm', 'heightCm'] as const).filter((key) => values[key].trim() !== '');
  for (const key of sides) {
    const size = Number(values[key]);
    if (!(size > 0) || size > 200) errors[key] = 'Between 0.5 and 200 cm.';
  }
  if (sides.length > 0 && sides.length < 3) {
    for (const key of ['lengthCm', 'breadthCm', 'heightCm'] as const) {
      if (values[key].trim() === '') errors[key] = 'Fill in all three sides, or leave all three empty.';
    }
  }
  return errors;
}

/** The API's field names for the form's fields, to show its refusals beside the right field. */
const API_FIELDS: Record<string, keyof ProductFormValues> = {
  name: 'name',
  description: 'description',
  price: 'price',
  discount: 'discount',
  category: 'category',
  materials: 'material',
  purity: 'purity',
  weight: 'weight',
  stock: 'stockQuantity',
  sku: 'sku',
  images: 'images',
  tags: 'tags',
  precautions: 'precautions',
  'dimensions.length': 'lengthCm',
  'dimensions.width': 'breadthCm',
  'dimensions.height': 'heightCm',
};

/**
 * The product form, for adding a piece and for editing one: grouped sections, errors beside each
 * field, and a save bar that stays in view. Saving waits for image uploads to finish.
 */
export function ProductForm({
  initial,
  mode,
  onSubmit,
}: Readonly<{
  initial: ProductFormValues;
  mode: 'create' | 'edit';
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}>) {
  const router = useRouter();
  const [values, setValues] = useState<ProductFormValues>(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [summary, setSummary] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesError, setCategoriesError] = useState('');

  useEffect(() => {
    let active = true;
    axiosInstance
      .get('/categories')
      .then((response) => active && setCategories(response.data.data.categories ?? []))
      .catch((err) => active && setCategoriesError(errorMessage(err, 'Categories could not be loaded. Reload the page to try again.')));
    return () => {
      active = false;
    };
  }, []);

  const set = <K extends keyof ProductFormValues>(key: K, value: ProductFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const invalid = (key: keyof ProductFormValues) => (errors[key] ? { 'aria-invalid': true as const, 'aria-describedby': `${key}-error` } : {});

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSummary('');
    const found = validate(values);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setSummary('Some fields need attention. They are marked below.');
      const first = Object.keys(found)[0];
      document.getElementById(first)?.focus();
      return;
    }
    if (uploading) {
      setSummary('Wait for the images to finish uploading, then save.');
      return;
    }
    setSaving(true);
    try {
      await onSubmit({
        name: values.name.trim(),
        description: values.description,
        price: Number(values.price),
        // A percentage off the price (the API's `discount` field), 0 for none
        discount: values.discount ? Number(values.discount) : 0,
        category: values.category,
        materials: values.material,
        purity: values.purity || undefined,
        weight: values.weight ? Number(values.weight) : undefined,
        // All three sides, or none (cleared on an edit): Shiprocket then uses the Settings box
        dimensions: values.lengthCm.trim()
          ? { length: Number(values.lengthCm), width: Number(values.breadthCm), height: Number(values.heightCm) }
          : mode === 'edit'
            ? { length: null, width: null, height: null }
            : undefined,
        stock: Number(values.stockQuantity),
        sku: values.sku.trim(),
        images: values.images.filter((img) => img.url),
        tags: values.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
        specifications: values.specifications.filter((spec) => spec.label && spec.value),
        precautions: values.precautions,
        ...(mode === 'edit' ? { isActive: values.isActive } : {}),
      });
    } catch (err) {
      // A 400 lists every field the API refused: show each beside its field
      const byField = fieldErrors(err);
      const mapped: Errors = {};
      const unplaced: string[] = [];
      for (const [field, message] of Object.entries(byField)) {
        const key = API_FIELDS[field];
        if (key) mapped[key] = message;
        else unplaced.push(`${field}: ${message}`);
      }
      setErrors(mapped);
      const fallback = errorMessage(err, mode === 'create' ? 'The product could not be created' : 'The product could not be saved');
      setSummary(unplaced.length > 0 ? unplaced.join('. ') : Object.keys(mapped).length > 0 ? 'The shop refused some fields. They are marked below.' : fallback);
      toast.error(Object.keys(mapped).length > 0 ? 'Some fields need attention' : fallback);
    } finally {
      setSaving(false);
    }
  };

  const price = Number(values.price);
  const discount = Number(values.discount);
  const salePrice = price > 0 && discount > 0 && discount <= 100 ? Math.round(price * (1 - discount / 100)) : null;

  return (
    <form onSubmit={handleSubmit} noValidate>
      {summary && (
        <div className="adm-panel mb-4 border-[#e6c3bf] bg-[#f6e3e1] px-4 py-3 text-sm text-ruby" role="alert">
          {summary}
        </div>
      )}

      <div className="adm-panel">
        <FormSection title="Basics" description="What the piece is called and where it is listed.">
          <Field label="Product Name" htmlFor="name" required error={errors.name}>
            <Input id="name" value={values.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Enamel Segmented Bangle Pastel Garden" {...invalid('name')} />
          </Field>
          <Field label="Description" htmlFor="description" required error={errors.description}>
            <Textarea id="description" rows={5} value={values.description} onChange={(e) => set('description', e.target.value)} placeholder="How it is made, how it wears, what it goes with" {...invalid('description')} />
          </Field>
          <div className="adm-fields-2">
            <Field label="Category" htmlFor="category" required error={errors.category ?? (categoriesError || undefined)}>
              <Select value={values.category} onValueChange={(value) => set('category', value)}>
                <SelectTrigger id="category" className="w-full" {...invalid('category')}>
                  <SelectValue placeholder="Choose a category" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((cat) => (
                    <SelectItem key={cat._id} value={cat._id}>
                      {cat.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="SKU" htmlFor="sku" required error={errors.sku} help="Your own code for the piece; it must be unique.">
              <Input id="sku" value={values.sku} onChange={(e) => set('sku', e.target.value)} placeholder="e.g. BG-PG" {...invalid('sku')} />
            </Field>
          </div>
          {mode === 'edit' && (
            <div className="flex items-center justify-between gap-4 border border-[var(--adm-line)] bg-[var(--adm-sunken)] px-4 py-3">
              <div>
                <label htmlFor="isActive" className="text-sm font-bold">
                  Shown in the shop
                </label>
                <p className="adm-help">Turn off to hide the piece without deleting it.</p>
              </div>
              <Switch id="isActive" checked={values.isActive} onCheckedChange={(checked) => set('isActive', checked)} />
            </div>
          )}
        </FormSection>

        <FormSection title="Price and stock" description="Prices include GST: the price shown is what the customer pays.">
          <div className="adm-fields-2">
            <Field label="Price (₹)" htmlFor="price" required error={errors.price}>
              <Input id="price" type="number" inputMode="decimal" min={1} step="any" value={values.price} onChange={(e) => set('price', e.target.value)} placeholder="e.g. 1200" {...invalid('price')} />
            </Field>
            <Field
              label="Discount (%)"
              htmlFor="discount"
              error={errors.discount}
              help={salePrice !== null ? `Sells at ${formatINR(salePrice)}` : 'Leave empty for no discount.'}
            >
              <Input id="discount" type="number" inputMode="numeric" min={0} max={100} step={1} value={values.discount} onChange={(e) => set('discount', e.target.value)} placeholder="e.g. 10" {...invalid('discount')} />
            </Field>
            <Field label="Stock Quantity" htmlFor="stockQuantity" required error={errors.stockQuantity}>
              <Input id="stockQuantity" type="number" inputMode="numeric" min={0} step={1} value={values.stockQuantity} onChange={(e) => set('stockQuantity', e.target.value)} placeholder="e.g. 10" {...invalid('stockQuantity')} />
            </Field>
          </div>
        </FormSection>

        <FormSection title="Images" description="The first photo is the main one in the shop. Square photos of at least 1,200 px look best.">
          <ImageUpload
            label="Product Images"
            value={values.images}
            onChange={(images) => set('images', images)}
            onBusyChange={setUploading}
            maxImages={10}
            required
            folder="products"
          />
        </FormSection>

        <FormSection title="Details" description="Shown on the product page.">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Material" htmlFor="material">
              <Input id="material" value={values.material} onChange={(e) => set('material', e.target.value)} placeholder="e.g. Brass, enamel" />
            </Field>
            <Field label="Purity" htmlFor="purity">
              <Input id="purity" value={values.purity} onChange={(e) => set('purity', e.target.value)} placeholder="e.g. 925 silver" />
            </Field>
            <Field label="Weight (grams)" htmlFor="weight" error={errors.weight} help="Shipping uses it; empty uses the weight in Settings.">
              <Input id="weight" type="number" inputMode="decimal" step="0.01" min={0} value={values.weight} onChange={(e) => set('weight', e.target.value)} placeholder="e.g. 25.5" {...invalid('weight')} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Parcel length (cm)" htmlFor="lengthCm" error={errors.lengthCm} help="For shipping. Leave the three sizes empty to use the box in Settings.">
              <Input id="lengthCm" type="number" inputMode="decimal" step="0.5" min={0} value={values.lengthCm} onChange={(e) => set('lengthCm', e.target.value)} {...invalid('lengthCm')} />
            </Field>
            <Field label="Parcel breadth (cm)" htmlFor="breadthCm" error={errors.breadthCm}>
              <Input id="breadthCm" type="number" inputMode="decimal" step="0.5" min={0} value={values.breadthCm} onChange={(e) => set('breadthCm', e.target.value)} {...invalid('breadthCm')} />
            </Field>
            <Field label="Parcel height (cm)" htmlFor="heightCm" error={errors.heightCm}>
              <Input id="heightCm" type="number" inputMode="decimal" step="0.5" min={0} value={values.heightCm} onChange={(e) => set('heightCm', e.target.value)} {...invalid('heightCm')} />
            </Field>
          </div>
          <Field label="Tags" htmlFor="tags" help="Separate with commas, e.g. festive, gift, bangle.">
            <Input id="tags" value={values.tags} onChange={(e) => set('tags', e.target.value)} />
          </Field>
          <Field label="Care Instructions & Precautions" htmlFor="precautions">
            <Textarea id="precautions" rows={4} value={values.precautions} onChange={(e) => set('precautions', e.target.value)} placeholder="e.g. Keep away from water and perfume. Store in the pouch." />
          </Field>
        </FormSection>

        <FormSection title="Specifications" description="Label and value pairs, such as Size: 2.4 or Finish: Matte.">
          {values.specifications.length > 0 && (
            <ul className="grid gap-3">
              {values.specifications.map((spec, index) => (
                <li key={index} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                  <Field label="Label" htmlFor={`spec-label-${index}`}>
                    <Input
                      id={`spec-label-${index}`}
                      value={spec.label}
                      onChange={(e) => set('specifications', values.specifications.map((s, i) => (i === index ? { ...s, label: e.target.value } : s)))}
                      placeholder="e.g. Size"
                    />
                  </Field>
                  <Field label="Value" htmlFor={`spec-value-${index}`}>
                    <Input
                      id={`spec-value-${index}`}
                      value={spec.value}
                      onChange={(e) => set('specifications', values.specifications.map((s, i) => (i === index ? { ...s, value: e.target.value } : s)))}
                      placeholder="e.g. 2.4"
                    />
                  </Field>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove specification ${index + 1}`}
                    onClick={() => set('specifications', values.specifications.filter((_, i) => i !== index))}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div>
            <Button type="button" variant="outline" onClick={() => set('specifications', [...values.specifications, { label: '', value: '' }])}>
              <Plus aria-hidden="true" />
              Add specification
            </Button>
          </div>
        </FormSection>
      </div>

      <SaveBar note={uploading ? 'Images are still uploading.' : mode === 'create' ? 'Fields marked * are required.' : undefined}>
        <Button type="button" variant="outline" onClick={() => router.push('/admin/products')}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving || uploading}>
          {saving && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          {mode === 'create' ? (saving ? 'Creating…' : 'Create product') : saving ? 'Saving…' : 'Save changes'}
        </Button>
      </SaveBar>
      <p className="sr-only" aria-live="polite">
        {saving ? 'Saving' : ''}
      </p>
    </form>
  );
}
