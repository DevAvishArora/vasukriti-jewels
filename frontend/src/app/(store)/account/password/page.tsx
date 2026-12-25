'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { m } from 'framer-motion';
import { Lock, Eye, EyeOff, Shield, Loader2, Check } from 'lucide-react';
import { AccountLayout } from '@/components/client/account/account-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';

const passwordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'Password must be at least 8 characters'),
  confirmPassword: z.string().min(1, 'Please confirm your password'),
}).refine((data) => data.newPassword === data.confirmPassword, {
  message: "Passwords don't match",
  path: ['confirmPassword'],
});

type PasswordFormData = z.infer<typeof passwordSchema>;

export default function ChangePasswordPage() {
  const [isLoading, setIsLoading] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
  } = useForm<PasswordFormData>({
    resolver: zodResolver(passwordSchema),
  });

  const onSubmit = async (data: PasswordFormData) => {
    setIsLoading(true);
    try {
      await axiosInstance.put('/users/change-password', {
        currentPassword: data.currentPassword,
        newPassword: data.newPassword,
      });
      
      toast.success('Password changed successfully', {
        description: 'Your password has been updated',
      });
      
      reset();
      setShowCurrentPassword(false);
      setShowNewPassword(false);
      setShowConfirmPassword(false);
    } catch (error) {
      console.error('Failed to change password:', error);
      let errorMessage = 'Failed to change password';
      if (error && typeof error === 'object' && 'response' in error) {
        const axiosError = error as { response?: { data?: { message?: string } } };
        errorMessage = axiosError.response?.data?.message || errorMessage;
      }
      toast.error(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AccountLayout>
      <div className="bg-paper border border-rule">
        {/* Header */}
        <div className="p-6 border-b border-rule">
          <div className="flex items-center gap-3">
            <Shield className="h-6 w-6" style={{ color: 'var(--color-gilt-700)' }} strokeWidth={1} />
            <div>
              <h2 className="font-display font-normal text-jade-800 text-2xl">Change Password</h2>
              <p className="text-xs uppercase tracking-wider text-ink-muted mt-1">
                Update your account password
              </p>
            </div>
          </div>
        </div>

        {/* Form */}
        <div className="p-6 md:p-8">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6 max-w-md">
            {/* Current Password */}
            <div className="space-y-2">
              <Label htmlFor="currentPassword" className="text-xs uppercase tracking-wider text-ink">
                Current Password
              </Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted" />
                <Input
                  id="currentPassword"
                  type={showCurrentPassword ? 'text' : 'password'}
                  {...register('currentPassword')}
                  autoComplete="current-password"
                  className="pl-10 pr-12 h-11 border-rule focus:border-jade-800"
                  placeholder="Enter current password"
                />
                <button
                  type="button"
                  aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                  onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                  className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-ink-muted hover:text-jade-800"
                >
                  {showCurrentPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              {errors.currentPassword && (
                <p className="text-xs text-ruby">{errors.currentPassword.message}</p>
              )}
            </div>

            {/* New Password */}
            <div className="space-y-2">
              <Label htmlFor="newPassword" className="text-xs uppercase tracking-wider text-ink">
                New Password
              </Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted" />
                <Input
                  id="newPassword"
                  type={showNewPassword ? 'text' : 'password'}
                  {...register('newPassword')}
                  autoComplete="new-password"
                  className="pl-10 pr-12 h-11 border-rule focus:border-jade-800"
                  placeholder="Enter new password"
                />
                <button
                  type="button"
                  aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                  onClick={() => setShowNewPassword(!showNewPassword)}
                  className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-ink-muted hover:text-jade-800"
                >
                  {showNewPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              {errors.newPassword && (
                <p className="text-xs text-ruby">{errors.newPassword.message}</p>
              )}
            </div>

            {/* Confirm Password */}
            <div className="space-y-2">
              <Label htmlFor="confirmPassword" className="text-xs uppercase tracking-wider text-ink">
                Confirm New Password
              </Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted" />
                <Input
                  id="confirmPassword"
                  type={showConfirmPassword ? 'text' : 'password'}
                  {...register('confirmPassword')}
                  autoComplete="new-password"
                  className="pl-10 pr-12 h-11 border-rule focus:border-jade-800"
                  placeholder="Confirm new password"
                />
                <button
                  type="button"
                  aria-label={showConfirmPassword ? 'Hide confirmed password' : 'Show confirmed password'}
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-ink-muted hover:text-jade-800"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              {errors.confirmPassword && (
                <p className="text-xs text-ruby">{errors.confirmPassword.message}</p>
              )}
            </div>

            {/* Password Requirements */}
            <div className="bg-ivory border border-rule p-4 space-y-2">
              <p className="text-xs font-medium text-ink uppercase tracking-wider">Password Requirements:</p>
              <ul className="space-y-1 text-xs text-ink-muted">
                <li className="flex items-center gap-2">
                  <Check className="h-3 w-3 text-ink-muted" />
                  At least 8 characters long. Common passwords are refused. Changing it signs you out on your other devices.
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-3 w-3 text-ink-muted" />
                  Mix of letters and numbers recommended
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-3 w-3 text-ink-muted" />
                  Use a unique password
                </li>
              </ul>
            </div>

            {/* Submit Button */}
            <Button
              type="submit"
              disabled={isLoading}
              className="w-full h-11 text-white text-xs tracking-wider uppercase"
              style={{ backgroundColor: 'var(--color-jade-800)' }}
            >
              {isLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Updating Password...
                </>
              ) : (
                <>
                  <Shield className="mr-2 h-4 w-4" />
                  Change Password
                </>
              )}
            </Button>
          </form>

          {/* Security Tips */}
          <m.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="mt-8 p-6 bg-jade-200/30 border border-blue-100"
          >
            <h3 className="font-display font-normal text-jade-800 text-sm mb-3 flex items-center gap-2">
              <Shield className="h-4 w-4" />
              Security Tips
            </h3>
            <ul className="space-y-2 text-xs text-jade-800">
              <li className="flex items-start gap-2">
                <span className="text-jade-700 mt-0.5">•</span>
                <span>Never share your password with anyone</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-jade-700 mt-0.5">•</span>
                <span>Use a unique password for this account</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-jade-700 mt-0.5">•</span>
                <span>Change your password regularly for better security</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-jade-700 mt-0.5">•</span>
                <span>Avoid using personal information in your password</span>
              </li>
            </ul>
          </m.div>
        </div>
      </div>
    </AccountLayout>
  );
}
