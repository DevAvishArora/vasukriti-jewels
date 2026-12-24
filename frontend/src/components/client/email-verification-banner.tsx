'use client';

import { useState } from 'react';
import { X, Mail, AlertCircle } from 'lucide-react';
import axiosInstance from '@/lib/axios';
import { toast } from 'sonner';

interface EmailVerificationBannerProps {
  readonly onDismiss?: () => void;
}

export default function EmailVerificationBanner({ onDismiss }: Readonly<EmailVerificationBannerProps>) {
  const [isResending, setIsResending] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);

  const handleResendEmail = async () => {
    try {
      setIsResending(true);
      const response = await axiosInstance.post('/auth/resend-verification');
      
      if (response.data.success) {
        toast.success('Verification email sent! Please check your inbox.');
      }
    } catch (error) {
      const errorMessage = (error as { response?: { data?: { message?: string } } }).response?.data?.message || 'Failed to send verification email';
      toast.error(errorMessage);
    } finally {
      setIsResending(false);
    }
  };

  const handleDismiss = () => {
    setIsDismissed(true);
    if (onDismiss) {
      onDismiss();
    }
  };

  if (isDismissed) {
    return null;
  }

  return (
    <div className="on-jade border-b border-gilt-500/50 bg-jade-800 text-ivory" role="status">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-16">
        <div className="flex items-center justify-between py-3 gap-4">
          <div className="flex items-center gap-3 flex-1">
            <AlertCircle className="h-5 w-5 flex-shrink-0 text-gilt-300" strokeWidth={1.4} aria-hidden="true" />
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1">
              <p className="text-sm font-medium">
                Please verify your email address to place orders.
              </p>
              <button
                onClick={handleResendEmail}
                disabled={isResending}
                className="sf-btn sf-btn-line-gilt sf-btn-sm whitespace-nowrap"
              >
                {isResending ? (
                  <>
                    <Mail className="h-3 w-3 mr-1 animate-pulse" />
                    Sending...
                  </>
                ) : (
                  <>
                    <Mail className="h-3 w-3 mr-1" />
                    Resend Email
                  </>
                )}
              </button>
            </div>
          </div>
          <button
            onClick={handleDismiss}
            className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-gilt-300 transition-colors hover:text-ivory"
            aria-label="Dismiss notification"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
