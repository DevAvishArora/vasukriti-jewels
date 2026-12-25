'use client';

import { useState } from 'react';
import { m } from 'framer-motion';
import { ThumbsUp, CheckCircle, MessageSquare } from 'lucide-react';
import Image from 'next/image';
import { Rating } from '@/components/ui/rating';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import axiosInstance from '@/lib/axios-instance';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/auth-store';

interface Review {
  _id: string;
  user: {
    fullName: string;
  };
  rating: number;
  title?: string;
  comment: string;
  images?: string[];
  isVerifiedPurchase: boolean;
  helpful: number;
  helpfulBy?: string[];
  adminResponse?: {
    message: string;
    respondedBy: {
      fullName: string;
    };
    respondedAt: string;
  };
  createdAt: string;
}

interface ReviewCardProps {
  readonly review: Review;
  readonly onHelpful?: () => void;
}

export function ReviewCard({ review, onHelpful }: ReviewCardProps) {
  const [isHelpful, setIsHelpful] = useState(false);
  const [helpfulCount, setHelpfulCount] = useState(review.helpful || 0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { isAuthenticated } = useAuthStore();

  const handleHelpful = async () => {
    if (!isAuthenticated) {
      toast.error('Please login to mark as helpful');
      return;
    }

    try {
      setIsSubmitting(true);
      const response = await axiosInstance.post(`/reviews/${review._id}/helpful`);
      const data = response.data.data;
      
      setHelpfulCount(data.helpful);
      setIsHelpful(data.markedByUser);
      toast.success(data.markedByUser ? 'Marked as helpful' : 'Removed from helpful');
      
      if (onHelpful) {
        onHelpful();
      }
    } catch (error) {
      console.error('Failed to mark as helpful:', error);
      toast.error('Failed to mark as helpful');
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  };

  return (
    <m.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="border-b border-rule py-6 last:border-0"
    >
      <div className="space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="font-display text-lg text-jade-800">{review.user.fullName}</span>
              {review.isVerifiedPurchase && (
                <Badge className="rounded-none bg-jade-800 font-label text-[0.7rem] uppercase tracking-[0.14em] text-gilt-300">
                  <CheckCircle className="h-3 w-3 mr-1" />
                  Verified Purchase
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Rating value={review.rating} size="sm" />
              <span className="text-sm text-ink-muted">
                {formatDate(review.createdAt)}
              </span>
            </div>
          </div>
        </div>

        {/* Title */}
        {review.title && (
          <h4 className="font-display text-lg text-ink">{review.title}</h4>
        )}

        {/* Comment */}
        <p className="text-ink leading-relaxed">{review.comment}</p>

        {/* Images */}
        {review.images && review.images.length > 0 && (
          <div className="flex gap-2 flex-wrap">
            {review.images.map((image) => (
              <div
                key={image}
                className="relative h-20 w-20 overflow-hidden border border-rule"
              >
                <Image
                  src={image}
                  alt="Review image"
                  fill
                  className="object-cover"
                />
              </div>
            ))}
          </div>
        )}

        {/* Admin Response */}
        {review.adminResponse && (
          <div className="bg-gilt-100/60 border border-gilt-500 p-4">
            <div className="flex items-start gap-2">
              <MessageSquare className="h-5 w-5 text-gilt-700 mt-0.5 flex-shrink-0" />
              <div className="flex-1">
                <p className="font-medium text-jade-800 text-sm mb-1">
                  Response from {review.adminResponse.respondedBy.fullName}
                </p>
                <p className="text-ink text-sm">{review.adminResponse.message}</p>
              </div>
            </div>
          </div>
        )}

        {/* Helpful Button */}
        <div className="flex items-center gap-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleHelpful}
            disabled={isSubmitting}
            className={isHelpful ? 'text-gilt-700' : 'text-ink-muted'}
          >
            <ThumbsUp className={`h-4 w-4 mr-2 ${isHelpful ? 'fill-gilt-500' : ''}`} />
            Helpful {helpfulCount > 0 && `(${helpfulCount})`}
          </Button>
        </div>
      </div>
    </m.div>
  );
}
