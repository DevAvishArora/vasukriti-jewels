'use client';

import { useState, useEffect } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { m } from 'framer-motion';
import { Shield, Edit2, Save, X, Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { AccountLayout } from '@/components/client/account/account-layout';
import { useAuthStore } from '@/store/auth-store';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage, fieldErrors } from '@/lib/api-error';
import { PhoneField } from '@/components/client/forms/phone-field';
import { phoneValueProblem, phoneValueToE164 } from '@/lib/phone';
import { EMAIL_MESSAGE, isValidEmail } from '@/lib/email';

const profileSchema = z.object({
  fullName: z.string().min(2, 'Name must be at least 2 characters'),
  // The server's checks: validator's isEmail, and an optional mobile number (lib/phone.ts)
  email: z.string().trim().refine(isValidEmail, EMAIL_MESSAGE),
  phone: z.string().superRefine((value, ctx) => {
    const problem = phoneValueProblem(value, false);
    if (problem) ctx.addIssue({ code: 'custom', message: problem });
  }),
  // Asked for only when the email changes: the server needs it to change the login email
  currentPassword: z.string().optional(),
});

type ProfileFormData = z.infer<typeof profileSchema>;

export default function ProfilePage() {
  const router = useRouter();
  const { user, updateUser } = useAuthStore();
  const [isEditing, setIsEditing] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
    control,
    setError,
  } = useForm<ProfileFormData>({
    resolver: zodResolver(profileSchema),
    mode: 'onTouched',
    defaultValues: {
      fullName: user?.fullName || '',
      email: user?.email || '',
      phone: user?.phone || '',
    },
  });

  // Follow the stored user (it is refreshed from /auth/me after load), but never while the
  // shopper is editing: that would wipe what they typed
  useEffect(() => {
    if (user && !isEditing) {
      reset({
        fullName: user.fullName,
        email: user.email,
        phone: user.phone || '',
      });
    }
  }, [user, reset, isEditing]);

  const emailValue = useWatch({ control, name: 'email' });
  const emailChanging =
    isEditing && !!user && !!emailValue && emailValue.trim().toLowerCase() !== user.email.toLowerCase();

  const onSubmit = async (data: ProfileFormData) => {
    if (emailChanging && !data.currentPassword) {
      setError('currentPassword', { message: 'Enter your current password to change your email' });
      return;
    }
    setIsLoading(true);
    try {
      const { currentPassword, ...typed } = data;
      // Sent as E.164, or empty to clear it
      const profile = { ...typed, email: typed.email.trim(), phone: phoneValueToE164(typed.phone) ?? '' };
      const response = await axiosInstance.put(
        '/users/profile',
        emailChanging ? { ...profile, currentPassword } : profile
      );
      const updatedUser = response.data.data?.user || response.data.data;

      // The server answers with the user as saved: a new email is unverified until confirmed
      updateUser({ ...user, ...updatedUser, id: updatedUser.id ?? updatedUser._id ?? user?.id });
      toast.success(response.data.message || 'Profile updated successfully');
      reset({ fullName: updatedUser.fullName, email: updatedUser.email, phone: updatedUser.phone || '', currentPassword: '' });
      setIsEditing(false);
    } catch (error) {
      const byField = fieldErrors(error);
      for (const [field, message] of Object.entries(byField)) {
        if (field === 'fullName' || field === 'email' || field === 'phone' || field === 'currentPassword') {
          setError(field, { message });
        }
      }
      toast.error(errorMessage(error, 'Failed to update profile'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleCancel = () => {
    reset();
    setIsEditing(false);
  };

  return (
    <AccountLayout>
      <div className="bg-paper border border-rule">
        {/* Header */}
        <div className="border-b border-rule p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-normal text-jade-800 text-2xl">My Profile</h2>
              <p className="mt-1 text-sm text-ink-muted">
                Manage your personal information
              </p>
            </div>
            {!isEditing && (
              <button
                onClick={() => setIsEditing(true)}
                className="sf-btn sf-btn-line sf-btn-sm shrink-0"
              >
                <Edit2 className="h-4 w-4" strokeWidth={1} />
                Edit Profile
              </button>
            )}
          </div>
        </div>

        {/* Profile Content */}
        <div className="p-4 sm:p-6">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
            {/* Avatar Section */}
            <div className="flex items-center gap-4 border-b border-rule pb-6 sm:gap-6">
              <div aria-hidden="true" className="sf-medallion h-16 w-16 shrink-0 sm:h-20 sm:w-20">
                <div className="flex items-center justify-center bg-jade-800 font-display text-2xl text-gilt-300 sm:text-3xl">
                  {user?.fullName?.charAt(0).toUpperCase()}
                </div>
              </div>
              <div className="min-w-0">
                <h3 className="font-display font-normal text-jade-800 text-lg">
                  {user?.fullName}
                </h3>
                <p className="truncate text-sm text-ink-muted">{user?.email}</p>
                <div className="flex items-center gap-2 mt-2">
                  {user?.isVerified ? (
                    <span className="inline-flex items-center gap-1 border border-jade-300 bg-jade-200/30 px-2 py-1 font-label text-xs uppercase tracking-[0.16em] text-jade-800">
                      <Shield className="h-3 w-3" strokeWidth={1} />
                      Verified
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 border border-gilt-500 bg-gilt-100 px-2 py-1 font-label text-xs uppercase tracking-[0.16em] text-gilt-800">
                      <Shield className="h-3 w-3" strokeWidth={1} />
                      Unverified
                    </span>
                  )}
                  {user?.role && user.role !== 'customer' && (
                    <span className="inline-flex items-center border border-rule bg-ivory px-2 py-1 font-label text-xs uppercase tracking-[0.16em] text-ink">
                      {user.role}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Form Fields */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Full Name */}
              <div className="md:col-span-2">
                <label htmlFor="fullName" className="sf-label">
                  Full Name
                </label>
                <input
                  id="fullName"
                  {...register('fullName')}
                  autoComplete="name"
                  disabled={!isEditing}
                  className={`sf-field ${isEditing ? '' : 'bg-ivory'}`}
                />
                {errors.fullName && (
                  <p className="text-xs text-ruby mt-1">
                    {errors.fullName.message}
                  </p>
                )}
              </div>

              {/* Email */}
              <div>
                <label htmlFor="email" className="sf-label">
                  Email Address
                </label>
                <input
                  id="email"
                  type="email"
                  {...register('email')}
                  autoComplete="email"
                  disabled={!isEditing}
                  className={`sf-field ${isEditing ? '' : 'bg-ivory'}`}
                />
                {errors.email && (
                  <p className="text-xs text-ruby mt-1">
                    {errors.email.message}
                  </p>
                )}
              </div>

              {/* Phone */}
              <Controller
                control={control}
                name="phone"
                render={({ field }) => (
                  <PhoneField
                    id="phone"
                    label="Phone Number"
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    disabled={!isEditing}
                    error={errors.phone?.message}
                    hint={isEditing ? 'Optional. Used for delivery updates.' : undefined}
                  />
                )}
              />

              {emailChanging && (
                <div className="md:col-span-2">
                  <label htmlFor="currentPassword" className="sf-label">
                    Current Password (needed to change your email)
                  </label>
                  <input
                    id="currentPassword"
                    type="password"
                    autoComplete="current-password"
                    {...register('currentPassword')}
                    className="sf-field"
                  />
                  {errors.currentPassword && (
                    <p className="text-xs text-ruby mt-1">{errors.currentPassword.message}</p>
                  )}
                  <p className="text-xs text-ink-muted mt-1">
                    You will need to verify the new address before you can place orders.
                  </p>
                </div>
              )}

              {/* Member Since */}
              <div className="md:col-span-2">
                <label htmlFor="memberSince" className="sf-label">
                  Member Since
                </label>
                <input
                  id="memberSince"
                  value={
                    user?.createdAt
                      ? new Date(user.createdAt).toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' })
                      : 'Not available'
                  }
                  readOnly
                  className="sf-field bg-ivory text-ink-muted"
                />
              </div>
            </div>

            {/* Action Buttons */}
            {isEditing && (
              <m.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex gap-3 pt-4 border-t border-rule"
              >
                <button
                  type="submit"
                  disabled={isLoading}
                  className="sf-btn sf-btn-jade flex-1 sm:flex-none"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <Save className="h-4 w-4" strokeWidth={1} />
                      Save Changes
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleCancel}
                  disabled={isLoading}
                  className="sf-btn sf-btn-line flex-1 sm:flex-none"
                >
                  <X className="h-4 w-4" strokeWidth={1} />
                  Cancel
                </button>
              </m.div>
            )}
          </form>

          {/* Additional Info */}
          {!isEditing && (
            <m.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.2 }}
              className="mt-8 p-6 border border-jade-300 bg-jade-200/30"
            >
              <h4 className="text-jade-800 mb-2 uppercase tracking-wider text-sm">
                Account Security
              </h4>
              <p className="text-sm text-jade-800 mb-4">
                Keep your account secure with a strong password that you use only here.
              </p>
              <button
                onClick={() => router.push('/account/password')}
                className="min-h-11 px-4 py-2 border border-rule text-jade-700 hover:border-jade-700 transition-colors text-xs uppercase tracking-wider"
              >
                Change Password
              </button>
            </m.div>
          )}
        </div>
      </div>
    </AccountLayout>
  );
}
