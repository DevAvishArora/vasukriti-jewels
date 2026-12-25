'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Field, FormSection, PageHeader, SaveBar } from '@/components/admin/kit';

export default function CreateUserPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    role: 'staff',
    isActive: true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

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
    if (!formData.password || formData.password.length < 8) newErrors.password = 'Password must be at least 8 characters';
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      document.getElementById(Object.keys(newErrors)[0])?.focus();
      return;
    }

    try {
      setLoading(true);
      await axiosInstance.post('/users', formData);
      toast.success('User created');
      router.push('/admin/users');
    } catch (error) {
      const message = errorMessage(error, 'Error creating user');
      setErrors({ submit: message });
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl">
      <PageHeader title="Add user" description="A new admin or staff account for the panel." back={{ href: '/admin/users', label: 'Users & Staff' }} />

      <form onSubmit={handleSubmit} noValidate>
        {errors.submit && (
          <div className="adm-panel mb-4 border-[#e6c3bf] bg-[#f6e3e1] px-4 py-3 text-sm text-ruby" role="alert">
            {errors.submit}
          </div>
        )}
        <div className="adm-panel">
          <FormSection title="Person" description="Who the account belongs to.">
            <Field label="Full Name" htmlFor="fullName" required error={errors.fullName}>
              <Input id="fullName" autoComplete="off" value={formData.fullName} onChange={(e) => set('fullName', e.target.value)} {...invalid('fullName')} />
            </Field>
            <div className="adm-fields-2">
              <Field label="Email" htmlFor="email" required error={errors.email}>
                <Input id="email" type="email" autoComplete="off" value={formData.email} onChange={(e) => set('email', e.target.value)} {...invalid('email')} />
              </Field>
              <Field label="Phone" htmlFor="phone">
                <Input id="phone" type="tel" value={formData.phone} onChange={(e) => set('phone', e.target.value)} />
              </Field>
            </div>
          </FormSection>
          <FormSection title="Access" description="Admin: full access. Staff: everything except Users & Staff and Settings.">
            <Field label="Password" htmlFor="password" required error={errors.password} help="At least 8 characters; common passwords are refused. Share it with the person privately; they can change it after signing in.">
              <Input id="password" type="password" autoComplete="new-password" value={formData.password} onChange={(e) => set('password', e.target.value)} {...invalid('password')} />
            </Field>
            <Field label="Role" htmlFor="role" required>
              <Select value={formData.role} onValueChange={(value) => set('role', value)}>
                <SelectTrigger id="role" className="w-full sm:w-[240px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="staff">Staff</SelectItem>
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
          </FormSection>
        </div>

        <SaveBar note="Fields marked * are required.">
          <Button type="button" variant="outline" onClick={() => router.push('/admin/users')} disabled={loading}>
            Cancel
          </Button>
          <Button type="submit" disabled={loading}>
            {loading && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            Create user
          </Button>
        </SaveBar>
      </form>
    </div>
  );
}
