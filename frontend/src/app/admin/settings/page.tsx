'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ErrorState, Field, FormSection, PageHeader, PageSkeleton, Panel, SaveBar } from '@/components/admin/kit';
import { contactSettingsErrors } from '@/lib/contact';
import { forgetPublicSettings } from '@/hooks/use-store-settings';

interface Settings {
  _id?: string;
  siteName: string;
  siteDescription: string;
  contactEmail: string;
  contactPhone: string;
  address: {
    street: string;
    city: string;
    state: string;
    zipCode: string;
    country: string;
  };
  currency: string;
  currencySymbol: string;
  timezone: string;
  tax: {
    enabled: boolean;
    gstRate: number;
    includedInPrice: boolean;
  };
  shipping: {
    enabled: boolean;
    freeShippingThreshold: number;
    defaultShippingCharge: number;
    estimatedDeliveryDays: {
      min: number;
      max: number;
    };
  };
  paymentGateways: {
    cod: {
      enabled: boolean;
      minOrderAmount: number;
      maxOrderAmount: number;
    };
    // Secrets are write-only: the server says whether each is set (keySecretSet) and never sends
    // it. keySecret here is only a replacement typed into the form; empty keeps the stored one.
    razorpay: {
      enabled: boolean;
      keyId?: string;
      keySecret?: string;
      keySecretSet?: boolean;
    };
    stripe: {
      enabled: boolean;
      publishableKey?: string;
      secretKey?: string;
      secretKeySet?: boolean;
    };
  };
  email: {
    enabled: boolean;
    provider: string;
    smtp?: {
      host: string;
      port: number;
      secure: boolean;
      user: string;
      password?: string;
      passwordSet?: boolean;
    };
    fromEmail: string;
    fromName: string;
  };
  order: {
    orderPrefix: string;
    minOrderAmount: number;
    autoConfirmOrders: boolean;
    allowCancellation: boolean;
    cancellationPeriodHours: number;
  };
  inventory: {
    lowStockThreshold: number;
    allowBackorders: boolean;
    autoReduceStock: boolean;
  };
  socialMedia: {
    facebook?: string;
    instagram?: string;
    twitter?: string;
    youtube?: string;
    pinterest?: string;
  };
  seo: {
    metaTitle?: string;
    metaDescription?: string;
    metaKeywords?: string[];
    googleAnalyticsId?: string;
    facebookPixelId?: string;
  };
  maintenance: {
    enabled: boolean;
    message: string;
  };
}

/** The value at a dotted path ('address.city'). */
function valueAt(settings: Settings, path: string): unknown {
  return path.split('.').reduce<unknown>((current, key) => (current as Record<string, unknown> | undefined)?.[key], settings);
}

/** Which tab holds the field at each error path, so a refused field's tab can be opened. */
const TAB_OF_FIELD: Array<[RegExp, string]> = [
  [/^socialMedia\./, 'social'],
  [/^(siteName|contactEmail|contactPhone|address\.)/, 'general'],
];

const TABS = [
  ['general', 'General'],
  ['tax', 'Tax'],
  ['shipping', 'Shipping'],
  ['payment', 'Payment'],
  ['email', 'Email'],
  ['order', 'Order'],
  ['social', 'Social'],
  ['maintenance', 'Maintenance'],
] as const;

export default function SettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>('');
  const [tab, setTab] = useState('general');
  // Contact field errors from the form check or the server, keyed by path ('socialMedia.instagram')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const fetchSettings = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const response = await axiosInstance.get('/settings');
      const data = response.data.data;

      // Ensure all nested objects are initialized
      setSettings({
        ...data,
        address: data.address || { street: '', city: '', state: '', zipCode: '', country: '' },
        tax: data.tax || { enabled: true, gstRate: 3, includedInPrice: false },
        shipping: data.shipping || {
          enabled: true,
          freeShippingThreshold: 5000,
          defaultShippingCharge: 100,
          estimatedDeliveryDays: { min: 3, max: 7 },
        },
        paymentGateways: data.paymentGateways || {
          cod: { enabled: true, minOrderAmount: 0, maxOrderAmount: 50000 },
          razorpay: { enabled: false, keyId: '', keySecretSet: false },
          stripe: { enabled: false, publishableKey: '', secretKeySet: false },
        },
        email: data.email || {
          enabled: false,
          provider: 'smtp',
          smtp: { host: '', port: 587, secure: false, user: '', passwordSet: false },
          fromEmail: '',
          fromName: '',
        },
        order: data.order || {
          orderPrefix: 'VKJ',
          minOrderAmount: 500,
          autoConfirmOrders: false,
          allowCancellation: true,
          cancellationPeriodHours: 24,
        },
        inventory: data.inventory || { lowStockThreshold: 10, allowBackorders: false, autoReduceStock: true },
        socialMedia: data.socialMedia || { facebook: '', instagram: '', twitter: '', youtube: '', pinterest: '' },
        seo: data.seo || { metaTitle: '', metaDescription: '', metaKeywords: [], googleAnalyticsId: '', facebookPixelId: '' },
        maintenance: data.maintenance || {
          enabled: false,
          message: 'We are currently under maintenance. Please check back soon.',
        },
      });
    } catch (err) {
      const failure = err as { response?: { status?: number; data?: { message?: string } } };
      if (failure?.response?.status === 429) {
        setError('Too many requests. Please wait a moment and try again.');
      } else {
        setError(failure?.response?.data?.message || 'Failed to load settings. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Debounce to avoid rate limits on mount
    const timer = setTimeout(() => {
      fetchSettings();
    }, 200);
    return () => clearTimeout(timer);
  }, [fetchSettings]);

  /** Opens the tab of the first refused field, so the person sees what to fix. */
  const showFirstError = (errors: Record<string, string>) => {
    const first = Object.keys(errors)[0];
    if (!first) return;
    const owner = TAB_OF_FIELD.find(([pattern]) => pattern.test(first));
    if (owner) setTab(owner[1]);
  };

  const handleSave = async () => {
    if (!settings) return;
    const formErrors = contactSettingsErrors(settings);
    setFieldErrors(formErrors);
    if (Object.keys(formErrors).length > 0) {
      showFirstError(formErrors);
      toast.error('Please correct the contact details', { description: Object.values(formErrors)[0] });
      return;
    }
    try {
      setSaving(true);
      const response = await axiosInstance.put('/settings', settings);
      // The answer says which secrets are now set; the typed replacements are cleared from the form
      const saved = response.data?.data;
      if (saved?.paymentGateways) {
        setSettings((current) => (current ? { ...current, paymentGateways: { ...current.paymentGateways, ...saved.paymentGateways } } : current));
      }
      // The storefront re-reads the contact details instead of showing the old ones
      forgetPublicSettings();
      toast.success('Settings saved successfully');
    } catch (err) {
      const response = (err as {
        response?: { data?: { message?: string; errors?: { field: string; message: string }[] } };
      }).response;
      const serverErrors = Object.fromEntries((response?.data?.errors ?? []).map((item) => [item.field, item.message]));
      setFieldErrors(serverErrors);
      showFirstError(serverErrors);
      toast.error(response?.data?.message ? `Failed to save settings: ${response.data.message}` : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const updateField = (path: string, value: unknown) => {
    if (!settings) return;
    const newSettings = { ...settings };
    const keys = path.split('.');
    let current: Record<string, unknown> = newSettings as Record<string, unknown>;
    for (let i = 0; i < keys.length - 1; i++) {
      current = current[keys[i]] as Record<string, unknown>;
    }
    const lastKey = keys.at(-1);
    if (lastKey) current[lastKey] = value;
    setSettings(newSettings);
    if (fieldErrors[path]) setFieldErrors((prev) => ({ ...prev, [path]: '' }));
  };

  if (loading) return <PageSkeleton label="Loading settings" />;

  if (error || !settings) {
    return (
      <div>
        <PageHeader title="Settings" description="How the shop runs: contact details, tax, shipping, payment and more." />
        <Panel>
          <ErrorState message={error || 'Failed to load settings'} onRetry={fetchSettings} />
        </Panel>
      </div>
    );
  }

  const idFor = (path: string) => `settings-${path.replace(/\./g, '-')}`;

  /** A text field bound to a settings path, with its server or form error. */
  const text = (path: string, label: string, options: { type?: string; placeholder?: string; help?: ReactNode; id?: string } = {}) => {
    const id = options.id ?? idFor(path);
    const fieldError = fieldErrors[path];
    return (
      <Field label={label} htmlFor={id} help={options.help} error={fieldError || undefined}>
        <Input
          id={id}
          type={options.type ?? 'text'}
          value={(valueAt(settings, path) as string | undefined) ?? ''}
          onChange={(e) => updateField(path, e.target.value)}
          placeholder={options.placeholder}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={fieldError ? `${id}-error` : undefined}
        />
      </Field>
    );
  };

  /**
   * A write-only secret: shows whether one is stored, and takes a replacement. Left empty, the
   * stored value is kept; the stored value is never sent to the browser.
   */
  const secret = (path: string, label: string, id: string) => {
    const isSet = valueAt(settings, `${path}Set`) === true;
    const statusId = `${id}-status`;
    return (
      <Field
        label={label}
        htmlFor={id}
        help={
          <span id={statusId} data-testid={`${id}-status`}>
            {isSet ? 'Set. Type a new value to replace it, or leave empty to keep it.' : 'Not set.'}
          </span>
        }
      >
        <Input
          id={id}
          type="password"
          autoComplete="new-password"
          value={(valueAt(settings, path) as string | undefined) ?? ''}
          onChange={(e) => updateField(path, e.target.value)}
          placeholder={isSet ? 'Saved (hidden)' : 'Not set'}
          aria-describedby={statusId}
        />
      </Field>
    );
  };

  /** A number field bound to a settings path. */
  const number = (path: string, label: string, options: { min?: number; max?: number; step?: number | string; integer?: boolean; help?: ReactNode; id?: string } = {}) => {
    const id = options.id ?? idFor(path);
    const value = valueAt(settings, path) as number | undefined;
    return (
      <Field label={label} htmlFor={id} help={options.help}>
        <Input
          id={id}
          type="number"
          inputMode={options.integer ? 'numeric' : 'decimal'}
          min={options.min}
          max={options.max}
          step={options.step}
          value={value ?? ''}
          onChange={(e) => updateField(path, options.integer ? Number.parseInt(e.target.value) : Number.parseFloat(e.target.value))}
        />
      </Field>
    );
  };

  /** An on/off setting: its label and what it does beside a switch. */
  const toggle = (path: string, label: string, help?: string) => {
    const id = idFor(path);
    return (
      <div className="flex items-center justify-between gap-4 border border-[var(--adm-line)] bg-[var(--adm-sunken)] px-4 py-3">
        <div className="min-w-0">
          <label htmlFor={id} className="text-sm font-bold">
            {label}
          </label>
          {help && <p className="adm-help">{help}</p>}
        </div>
        <Switch id={id} checked={Boolean(valueAt(settings, path))} onCheckedChange={(checked) => updateField(path, checked)} />
      </div>
    );
  };

  return (
    <div>
      <PageHeader title="Settings" description="How the shop runs: contact details, tax, shipping, payment and more. Changes apply when you save." />

      <Tabs value={tab} onValueChange={setTab} className="gap-5">
        <TabsList aria-label="Settings sections">
          {TABS.map(([value, label]) => (
            <TabsTrigger key={value} value={value}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="general" className="adm-panel">
          <FormSection
            title="Site information"
            description="The name, contact email, phone and address show on the storefront (footer, contact, FAQ and policy pages) and in order emails. Leave a field empty to hide it."
          >
            <div className="adm-fields-2">
              {text('siteName', 'Site Name', { id: 'settings-site-name' })}
              {text('contactEmail', 'Contact Email', { type: 'email', id: 'settings-contact-email' })}
            </div>
            <Field label="Site Description" htmlFor="settings-site-description">
              <Textarea id="settings-site-description" value={settings.siteDescription ?? ''} onChange={(e) => updateField('siteDescription', e.target.value)} rows={3} />
            </Field>
            <div className="adm-fields-2">
              {text('contactPhone', 'Contact Phone', { type: 'tel', id: 'settings-contact-phone' })}
              {text('timezone', 'Timezone', { id: 'settings-timezone' })}
            </div>
          </FormSection>
          <FormSection title="Address" description="The shop's postal address.">
            {text('address.street', 'Street Address')}
            <div className="adm-fields-2">
              {text('address.city', 'City')}
              {text('address.state', 'State')}
              {text('address.zipCode', 'PIN Code')}
              {text('address.country', 'Country')}
            </div>
          </FormSection>
          <FormSection title="Currency">
            <div className="adm-fields-2">
              {text('currency', 'Currency Code', { id: 'settings-currency-code' })}
              {text('currencySymbol', 'Currency Symbol', { id: 'settings-currency-symbol' })}
            </div>
          </FormSection>
        </TabsContent>

        <TabsContent value="tax" className="adm-panel">
          <FormSection title="GST" description="Prices on the shop include GST; the checkout shows the GST included.">
            {toggle('tax.enabled', 'Enable tax', 'Apply tax to all orders.')}
            <div className="sm:max-w-[240px]">{number('tax.gstRate', 'GST Rate (%)', { min: 0, max: 100, step: 0.1, id: 'settings-gst-rate' })}</div>
            {toggle('tax.includedInPrice', 'Tax included in price', 'Product prices include tax.')}
          </FormSection>
        </TabsContent>

        <TabsContent value="shipping" className="adm-panel">
          <FormSection title="Shipping" description="What delivery costs and how long it takes.">
            {toggle('shipping.enabled', 'Enable shipping', 'Allow shipping for orders.')}
            <div className="adm-fields-2">
              {number('shipping.freeShippingThreshold', 'Free Shipping Threshold (₹)', { min: 0, help: 'Orders above this amount ship free.', id: 'settings-free-shipping-threshold' })}
              {number('shipping.defaultShippingCharge', 'Default Shipping Charge (₹)', { min: 0, id: 'settings-default-shipping-charge' })}
              {number('shipping.estimatedDeliveryDays.min', 'Min Delivery Days', { min: 1, integer: true, id: 'settings-min-delivery-days' })}
              {number('shipping.estimatedDeliveryDays.max', 'Max Delivery Days', { min: 1, integer: true, id: 'settings-max-delivery-days' })}
            </div>
          </FormSection>
        </TabsContent>

        <TabsContent value="payment" className="adm-panel">
          <FormSection title="Cash on Delivery" description="Offered at checkout when switched on, for orders within these amounts.">
            {toggle('paymentGateways.cod.enabled', 'Enable COD')}
            <div className="adm-fields-2">
              {number('paymentGateways.cod.minOrderAmount', 'Min Order Amount (₹)', { min: 0, id: 'settings-min-order-amount' })}
              {number('paymentGateways.cod.maxOrderAmount', 'Max Order Amount (₹)', { min: 0, id: 'settings-max-order-amount' })}
            </div>
          </FormSection>
          <FormSection title="Razorpay" description="Online payment by card, UPI and net banking.">
            {toggle('paymentGateways.razorpay.enabled', 'Enable Razorpay')}
            {text('paymentGateways.razorpay.keyId', 'Key ID', { placeholder: 'rzp_live_xxxxx', id: 'settings-key-id' })}
            {secret('paymentGateways.razorpay.keySecret', 'Key Secret', 'settings-key-secret')}
            <p className="text-sm text-muted-foreground">
              Checkout uses the keys set on the server (RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Render), not these fields.
            </p>
          </FormSection>
          <FormSection title="Stripe">
            {toggle('paymentGateways.stripe.enabled', 'Enable Stripe')}
            {text('paymentGateways.stripe.publishableKey', 'Publishable Key', { placeholder: 'pk_live_xxxxx', id: 'settings-publishable-key' })}
            {secret('paymentGateways.stripe.secretKey', 'Secret Key', 'settings-secret-key')}
          </FormSection>
        </TabsContent>

        <TabsContent value="email" className="adm-panel">
          <FormSection title="Email" description="Who order and account emails come from.">
            {toggle('email.enabled', 'Enable email')}
            <div className="adm-fields-2">
              {text('email.fromEmail', 'From Email', { type: 'email', id: 'settings-from-email' })}
              {text('email.fromName', 'From Name', { id: 'settings-from-name' })}
            </div>
          </FormSection>
        </TabsContent>

        <TabsContent value="order" className="adm-panel">
          <FormSection title="Orders">
            <div className="adm-fields-2">
              {text('order.orderPrefix', 'Order Prefix', { help: 'Used in order numbers, e.g. VKJ-123.', id: 'settings-order-prefix' })}
              {number('order.minOrderAmount', 'Minimum Order Amount (₹)', { min: 0, id: 'settings-minimum-order-amount' })}
            </div>
            {toggle('order.autoConfirmOrders', 'Auto confirm orders', 'Automatically confirm new orders.')}
            {toggle('order.allowCancellation', 'Allow cancellation', 'Let customers cancel orders.')}
            <div className="sm:max-w-[280px]">
              {number('order.cancellationPeriodHours', 'Cancellation Period (Hours)', { min: 1, integer: true, help: 'Time allowed for order cancellation.', id: 'settings-cancellation-period' })}
            </div>
          </FormSection>
          <FormSection title="Inventory">
            <div className="sm:max-w-[280px]">{number('inventory.lowStockThreshold', 'Low Stock Threshold', { min: 0, integer: true, id: 'settings-low-stock-threshold' })}</div>
            {toggle('inventory.allowBackorders', 'Allow backorders', 'Allow orders when out of stock.')}
            {toggle('inventory.autoReduceStock', 'Auto reduce stock', 'Reduce stock on order placement.')}
          </FormSection>
        </TabsContent>

        <TabsContent value="social" className="adm-panel">
          <FormSection title="Social media" description="Full web addresses (https://…). The storefront footer shows an icon for each one filled in.">
            {text('socialMedia.facebook', 'Facebook', { type: 'url', placeholder: 'https://facebook.com/yourpage', id: 'settings-social-facebook' })}
            {text('socialMedia.instagram', 'Instagram', { type: 'url', placeholder: 'https://instagram.com/yourprofile', id: 'settings-social-instagram' })}
            {text('socialMedia.twitter', 'Twitter', { type: 'url', placeholder: 'https://twitter.com/yourhandle', id: 'settings-social-twitter' })}
            {text('socialMedia.youtube', 'YouTube', { type: 'url', placeholder: 'https://youtube.com/yourchannel', id: 'settings-social-youtube' })}
            {text('socialMedia.pinterest', 'Pinterest', { type: 'url', placeholder: 'https://pinterest.com/yourprofile', id: 'settings-social-pinterest' })}
          </FormSection>
          <FormSection title="Search engines" description="How the shop appears in search results and analytics.">
            {text('seo.metaTitle', 'Meta Title', { id: 'settings-meta-title' })}
            <Field label="Meta Description" htmlFor="settings-meta-description">
              <Textarea id="settings-meta-description" value={settings.seo.metaDescription || ''} onChange={(e) => updateField('seo.metaDescription', e.target.value)} rows={3} />
            </Field>
            <div className="adm-fields-2">
              {text('seo.googleAnalyticsId', 'Google Analytics ID', { placeholder: 'G-XXXXXXXXXX', id: 'settings-google-analytics-id' })}
              {text('seo.facebookPixelId', 'Facebook Pixel ID', { placeholder: '123456789012345', id: 'settings-facebook-pixel-id' })}
            </div>
          </FormSection>
        </TabsContent>

        <TabsContent value="maintenance" className="adm-panel">
          <FormSection title="Maintenance mode" description="Shows a message to visitors instead of the shop.">
            {toggle('maintenance.enabled', 'Enable maintenance mode', 'The site will show the maintenance message.')}
            <Field label="Maintenance Message" htmlFor="settings-maintenance-message">
              <Textarea id="settings-maintenance-message" value={settings.maintenance.message} onChange={(e) => updateField('maintenance.message', e.target.value)} rows={4} />
            </Field>
          </FormSection>
        </TabsContent>
      </Tabs>

      <SaveBar note="Saves every tab at once.">
        <Button onClick={handleSave} disabled={saving}>
          {saving && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          {saving ? 'Saving...' : 'Save Changes'}
        </Button>
      </SaveBar>
    </div>
  );
}
