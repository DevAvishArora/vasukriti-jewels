'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { errorMessage, fieldErrors } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Field, FormSection, SaveBar } from '@/components/admin/kit';

export interface CouponFormValues {
  code: string;
  description: string;
  discountType: 'percentage' | 'fixed';
  discountValue: string;
  minimumOrderValue: string;
  maximumDiscount: string;
  validFrom: string;
  validUntil: string;
  usageLimit: string;
  usageLimitPerUser: string;
  isActive: boolean;
}

export const EMPTY_COUPON: CouponFormValues = {
  code: '',
  description: '',
  discountType: 'percentage',
  discountValue: '',
  minimumOrderValue: '',
  maximumDiscount: '',
  validFrom: '',
  validUntil: '',
  usageLimit: '',
  usageLimitPerUser: '',
  isActive: true,
};

/**
 * A stored date as the value of a datetime-local field, in the admin's own time zone (the field
 * has no zone; showing the UTC digits moved every coupon's times by the zone offset).
 */
export function toLocalInput(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

/** A datetime-local value (the admin's own time) as an ISO date with its zone, for the API. */
function fromLocalInput(value: string): string {
  return new Date(value).toISOString();
}

type Errors = Partial<Record<keyof CouponFormValues, string>>;

function validate(values: CouponFormValues): Errors {
  const errors: Errors = {};
  if (!values.code.trim()) errors.code = 'Enter a code, for example DIWALI10.';
  else if (!/^[A-Za-z0-9_-]+$/.test(values.code.trim())) errors.code = 'Use letters, numbers, - and _ only.';
  if (!values.description.trim()) errors.description = 'Say what the coupon gives, as customers will see it.';
  const value = Number(values.discountValue);
  if (values.discountValue.trim() === '' || !Number.isFinite(value) || value <= 0) errors.discountValue = 'Enter a discount greater than 0.';
  else if (values.discountType === 'percentage' && value > 100) errors.discountValue = 'A percentage discount cannot be more than 100%.';
  if (values.minimumOrderValue.trim() !== '' && !(Number(values.minimumOrderValue) >= 0)) errors.minimumOrderValue = 'Enter 0 or more.';
  if (values.maximumDiscount.trim() !== '' && !(Number(values.maximumDiscount) > 0)) errors.maximumDiscount = 'Enter an amount greater than 0, or leave it empty.';
  if (!values.validUntil) errors.validUntil = 'Choose when the coupon ends.';
  else if (values.validFrom && new Date(values.validUntil) <= new Date(values.validFrom)) errors.validUntil = 'The end must be after the start.';
  if (values.usageLimit.trim() !== '' && !(Number.isInteger(Number(values.usageLimit)) && Number(values.usageLimit) >= 1)) {
    errors.usageLimit = 'Enter a whole number of 1 or more, or leave it empty.';
  }
  if (values.usageLimitPerUser.trim() !== '' && !(Number.isInteger(Number(values.usageLimitPerUser)) && Number(values.usageLimitPerUser) >= 1)) {
    errors.usageLimitPerUser = 'Enter a whole number of 1 or more, or leave it empty.';
  }
  return errors;
}

/** The API's field names (coupon create and update) mapped to this form's fields. */
const API_FIELDS: Record<string, keyof CouponFormValues> = {
  code: 'code',
  description: 'description',
  discountType: 'discountType',
  discountValue: 'discountValue',
  minOrderAmount: 'minimumOrderValue',
  maxDiscountAmount: 'maximumDiscount',
  validFrom: 'validFrom',
  validUntil: 'validUntil',
  usageLimit: 'usageLimit',
  usageLimitPerUser: 'usageLimitPerUser',
};

export function CouponForm({
  initial,
  mode,
  onSubmit,
}: Readonly<{
  initial: CouponFormValues;
  mode: 'create' | 'edit';
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}>) {
  const router = useRouter();
  const [values, setValues] = useState<CouponFormValues>(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [summary, setSummary] = useState('');
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof CouponFormValues>(key: K, value: CouponFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  };
  const invalid = (key: keyof CouponFormValues) => (errors[key] ? { 'aria-invalid': true as const } : {});

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSummary('');
    const found = validate(values);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      const first = Object.keys(found)[0] as keyof CouponFormValues;
      toast.error(found[first] ?? 'Some fields need attention');
      document.getElementById(first)?.focus();
      return;
    }
    setSaving(true);
    try {
      await onSubmit({
        code: values.code.trim(),
        description: values.description,
        discountType: values.discountType,
        discountValue: Number.parseFloat(values.discountValue),
        minOrderAmount: values.minimumOrderValue ? Number.parseFloat(values.minimumOrderValue) : 0,
        maxDiscountAmount: values.maximumDiscount && values.discountType === 'percentage' ? Number.parseFloat(values.maximumDiscount) : null,
        validFrom: values.validFrom ? fromLocalInput(values.validFrom) : mode === 'create' ? new Date().toISOString() : undefined,
        validUntil: fromLocalInput(values.validUntil),
        usageLimit: values.usageLimit ? Number.parseInt(values.usageLimit, 10) : null,
        usageLimitPerUser: values.usageLimitPerUser ? Number.parseInt(values.usageLimitPerUser, 10) : null,
        isActive: values.isActive,
      });
    } catch (err) {
      const byField = fieldErrors(err);
      const mapped: Errors = {};
      const unplaced: string[] = [];
      for (const [field, message] of Object.entries(byField)) {
        const key = API_FIELDS[field];
        if (key) mapped[key] = message;
        else unplaced.push(`${field}: ${message}`);
      }
      setErrors(mapped);
      const message = unplaced.length > 0 ? unplaced.join('. ') : Object.keys(mapped).length > 0 ? 'Some fields need attention. They are marked below.' : errorMessage(err);
      setSummary(message);
      toast.error(`${mode === 'create' ? 'The coupon could not be created' : 'The coupon could not be saved'}: ${Object.values(mapped)[0] ?? message}`);
    } finally {
      setSaving(false);
    }
  };

  const percentage = values.discountType === 'percentage';

  return (
    <form onSubmit={handleSubmit} noValidate>
      {summary && (
        <div className="adm-panel mb-4 border-[#e6c3bf] bg-[#f6e3e1] px-4 py-3 text-sm text-ruby" role="alert">
          {summary}
        </div>
      )}
      <div className="adm-panel">
        <FormSection title="Code" description="What customers type at checkout, and what they are told it gives.">
          <Field label="Coupon Code" htmlFor="code" required error={errors.code} help="Saved in capitals.">
            <Input
              id="code"
              value={values.code}
              onChange={(e) => set('code', e.target.value)}
              placeholder="e.g. DIWALI10"
              className="uppercase"
              autoCapitalize="characters"
              {...invalid('code')}
            />
          </Field>
          <Field label="Description" htmlFor="description" required error={errors.description}>
            <Textarea
              id="description"
              rows={3}
              value={values.description}
              onChange={(e) => set('description', e.target.value)}
              placeholder="e.g. 10% off your order"
              {...invalid('description')}
            />
          </Field>
        </FormSection>

        <FormSection title="Discount" description="Prices include GST; the discount comes off the price the customer sees.">
          <div className="adm-fields-2">
            <Field label="Discount Type" htmlFor="discountType" required>
              <Select value={values.discountType} onValueChange={(value) => set('discountType', value as CouponFormValues['discountType'])}>
                <SelectTrigger id="discountType" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="percentage">Percentage</SelectItem>
                  <SelectItem value="fixed">Fixed amount (₹)</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field
              label="Discount Value"
              htmlFor="discountValue"
              required
              error={errors.discountValue}
              help={percentage ? 'A percentage, e.g. 20 for 20% off (100 at most).' : 'An amount in rupees.'}
            >
              <Input
                id="discountValue"
                type="number"
                inputMode="decimal"
                min="0"
                max={percentage ? 100 : undefined}
                step="0.01"
                value={values.discountValue}
                onChange={(e) => set('discountValue', e.target.value)}
                placeholder={percentage ? '20' : '300'}
                {...invalid('discountValue')}
              />
            </Field>
            <Field label="Minimum Order Value (₹)" htmlFor="minimumOrderValue" error={errors.minimumOrderValue} help="Leave empty for no minimum.">
              <Input
                id="minimumOrderValue"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={values.minimumOrderValue}
                onChange={(e) => set('minimumOrderValue', e.target.value)}
                placeholder="0"
                {...invalid('minimumOrderValue')}
              />
            </Field>
            {percentage && (
              <Field label="Maximum Discount (₹)" htmlFor="maximumDiscount" error={errors.maximumDiscount} help="A cap on the rupees taken off. Optional.">
                <Input
                  id="maximumDiscount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={values.maximumDiscount}
                  onChange={(e) => set('maximumDiscount', e.target.value)}
                  placeholder="No cap"
                  {...invalid('maximumDiscount')}
                />
              </Field>
            )}
          </div>
        </FormSection>

        <FormSection title="When and how often" description="Times are in your own time zone.">
          <div className="adm-fields-2">
            <Field label="Valid From" htmlFor="validFrom" help={mode === 'create' ? 'Leave empty to start now.' : undefined}>
              <Input id="validFrom" type="datetime-local" value={values.validFrom} onChange={(e) => set('validFrom', e.target.value)} />
            </Field>
            <Field label="Valid Until" htmlFor="validUntil" required error={errors.validUntil}>
              <Input id="validUntil" type="datetime-local" value={values.validUntil} onChange={(e) => set('validUntil', e.target.value)} {...invalid('validUntil')} />
            </Field>
            <Field label="Total Usage Limit" htmlFor="usageLimit" error={errors.usageLimit} help="How many orders may use it in all. Leave empty for no limit.">
              <Input
                id="usageLimit"
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                value={values.usageLimit}
                onChange={(e) => set('usageLimit', e.target.value)}
                placeholder="Unlimited"
                {...invalid('usageLimit')}
              />
            </Field>
            <Field label="Uses Per Customer" htmlFor="usageLimitPerUser" error={errors.usageLimitPerUser} help="How many orders one customer may use it on, e.g. 1 for a welcome code. Leave empty for no limit.">
              <Input
                id="usageLimitPerUser"
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                value={values.usageLimitPerUser}
                onChange={(e) => set('usageLimitPerUser', e.target.value)}
                placeholder="Unlimited"
                {...invalid('usageLimitPerUser')}
              />
            </Field>
          </div>
          <div className="flex items-center justify-between gap-4 border border-[var(--adm-line)] bg-[var(--adm-sunken)] px-4 py-3">
            <div>
              <label htmlFor="isActive" className="text-sm font-bold">
                Turned on
              </label>
              <p className="adm-help">A coupon that is off cannot be used, even within its dates.</p>
            </div>
            <Switch id="isActive" checked={values.isActive} onCheckedChange={(checked) => set('isActive', checked)} />
          </div>
        </FormSection>
      </div>

      <SaveBar note={mode === 'create' ? 'Fields marked * are required.' : undefined}>
        <Button type="button" variant="outline" onClick={() => router.push('/admin/coupons')}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          {mode === 'create' ? 'Create Coupon' : 'Update Coupon'}
        </Button>
      </SaveBar>
    </form>
  );
}
