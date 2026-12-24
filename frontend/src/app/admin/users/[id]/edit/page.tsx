'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ErrorState, Field, FormSection, PageHeader, PageSkeleton, Panel, SaveBar } from '@/components/admin/kit';

export default function EditUserPage() {
  const router = useRouter();
  const params = useParams();
  const userId = params.id as string;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    phone: '',
    role: 'staff',
    isActive: true,
    isVerified: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setLoadError('');
        const response = await axiosInstance.get(`/users/${userId}`);
        const user = response.data.data.user;
        if (!active) return;
        setFormData({
          fullName: user.fullName,
          email: user.email,
          phone: user.phone || '',
          role: user.role,
          isActive: user.isActive,
          isVerified: user.isVerified,
        });
      } catch (error) {
        if (active) setLoadError(errorMessage(error, 'The user could not be loaded'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [userId, reloadKey]);

  const set = <K extends keyof typeof formData>(key: K, value: (typeof formData)[K]) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: '' }));
  };
  const invalid = (key: string) => (errors[key] ? { 'aria-invalid': true as const, 'aria-describedby': `${key}-error` } : {});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});
    const newErrors: Record<string, string> = {};
    if (!formData.fullName.trim()) newErrors.fullName = 'Full name is required';
    if (!formData.email.trim()) newErrors.email = 'Email is required';
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      document.getElementById(Object.keys(newErrors)[0])?.focus();
      return;
    }
    try {
      setSubmitting(true);
      await axiosInstance.put(`/users/${userId}`, formData);
      toast.success('User saved');
      router.push('/admin/users');
    } catch (error) {
      const message = errorMessage(error, 'Error updating user');
      setErrors({ submit: message });
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <PageSkeleton label="Loading the user" />;
  if (loadError) {
    return (
      <div>
        <PageHeader title="Edit user" back={{ href: '/admin/users', label: 'Users & Staff' }} />
        <Panel>
          <ErrorState message={loadError} onRetry={() => setReloadKey((key) => key + 1)} />
        </Panel>
      </div>
    );
  }

  return (
    <div className="max-w-4xl">
      <PageHeader title={formData.fullName || 'Edit user'} description="Details, role and access." back={{ href: `/admin/users/${userId}`, label: 'User' }} />

      <form onSubmit={handleSubmit} noValidate>
        {errors.submit && (
          <div className="adm-panel mb-4 border-[#e6c3bf] bg-[#f6e3e1] px-4 py-3 text-sm text-ruby" role="alert">
            {errors.submit}
          </div>
        )}
        <div className="adm-panel">
          <FormSection title="Person">
            <Field label="Full Name" htmlFor="fullName" required error={errors.fullName}>
              <Input id="fullName" value={formData.fullName} onChange={(e) => set('fullName', e.target.value)} {...invalid('fullName')} />
            </Field>
            <div className="adm-fields-2">
              <Field label="Email" htmlFor="email" required error={errors.email}>
                <Input id="email" type="email" value={formData.email} onChange={(e) => set('email', e.target.value)} {...invalid('email')} />
              </Field>
              <Field label="Phone" htmlFor="phone">
                <Input id="phone" type="tel" value={formData.phone} onChange={(e) => set('phone', e.target.value)} />
              </Field>
            </div>
          </FormSection>
          <FormSection title="Access" description="Admin: full access. Staff: the panel without Users & Staff and Settings. Customer: the shop only.">
            <Field label="Role" htmlFor="role" required>
              <Select value={formData.role} onValueChange={(value) => set('role', value)}>
                <SelectTrigger id="role" className="w-full sm:w-[240px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="staff">Staff</SelectItem>
                  <SelectItem value="customer">Customer</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <div className="flex items-center justify-between gap-4 border border-[var(--adm-line)] bg-[var(--adm-sunken)] px-4 py-3">
              <div>
                <label htmlFor="isActive" className="text-sm font-bold">
                  Active
                </label>
                <p className="adm-help">The person can sign in.</p>
              </div>
              <Switch id="isActive" checked={formData.isActive} onCheckedChange={(checked: boolean) => set('isActive', checked)} />
            </div>
            <div className="flex items-center justify-between gap-4 border border-[var(--adm-line)] bg-[var(--adm-sunken)] px-4 py-3">
              <div>
                <label htmlFor="isVerified" className="text-sm font-bold">
                  Email verified
                </label>
                <p className="adm-help">Mark the email address as confirmed.</p>
              </div>
              <Switch id="isVerified" checked={formData.isVerified} onCheckedChange={(checked: boolean) => set('isVerified', checked)} />
            </div>
          </FormSection>
        </div>

        <SaveBar>
          <Button type="button" variant="outline" onClick={() => router.back()} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            Save changes
          </Button>
        </SaveBar>
      </form>
    </div>
  );
}
