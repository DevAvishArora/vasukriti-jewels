'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { m, AnimatePresence } from 'framer-motion';
import { Star } from 'lucide-react';
import { Rating } from '@/components/ui/rating';
import { ReviewCard } from './review-card';
import { ReviewForm } from './review-form';
import { useAuthStore } from '@/store/auth-store';
import axiosInstance from '@/lib/axios-instance';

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

/** The score of every approved review of the piece (GET /reviews/product/:id `summary`). */
interface ReviewSummary {
  average: number;
  count: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

interface ProductReviewsProps {
  readonly productId: string;
}

const STARS = [5, 4, 3, 2, 1] as const;
const EMPTY_SUMMARY: ReviewSummary = { average: 0, count: 0, distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } };
const PAGE_SIZE = 10;

export function ProductReviews({ productId }: ProductReviewsProps) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [summary, setSummary] = useState<ReviewSummary>(EMPTY_SUMMARY);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [loadingMore, setLoadingMore] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const { isAuthenticated } = useAuthStore();
  // After signing in, the shopper comes back to this product to write the review
  const pathname = usePathname();

  const load = useCallback(
    async (pageToLoad: number) => {
      const response = await axiosInstance.get(`/reviews/product/${productId}`, {
        params: { page: pageToLoad, limit: PAGE_SIZE },
      });
      const data = response.data.data;
      setReviews((previous) => (pageToLoad === 1 ? data.reviews : [...previous, ...data.reviews]));
      setHasMore(data.pagination.current < data.pagination.pages);
      setSummary(data.summary ?? EMPTY_SUMMARY);
      setPage(pageToLoad);
    },
    [productId]
  );

  const reload = useCallback(() => {
    setStatus('loading');
    load(1)
      .then(() => setStatus('ready'))
      .catch(() => setStatus('failed'));
  }, [load]);

  useEffect(() => {
    let active = true;
    load(1)
      .then(() => active && setStatus('ready'))
      .catch(() => active && setStatus('failed'));
    return () => {
      active = false;
    };
  }, [load]);

  const loadMore = () => {
    setLoadingMore(true);
    load(page + 1)
      .catch(() => {
        // The reviews already shown stay, and the button stays to try again
      })
      .finally(() => setLoadingMore(false));
  };

  const handleReviewSubmitted = () => {
    setShowForm(false);
    reload();
  };

  let writeAction: React.ReactNode = null;
  if (!isAuthenticated) {
    writeAction = (
      <Link href={`/login?redirect=${encodeURIComponent(pathname || '/')}`} className="sf-btn sf-btn-line sf-btn-sm">
        Sign in to write a review
      </Link>
    );
  } else if (!showForm) {
    writeAction = (
      <button type="button" onClick={() => setShowForm(true)} className="sf-btn sf-btn-jade sf-btn-sm">
        Write a review
      </button>
    );
  }

  const form = (
    <AnimatePresence>
      {showForm && (
        <m.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          className="overflow-hidden"
        >
          <div className="mx-auto mt-8 max-w-2xl border border-rule bg-paper p-6 text-left sm:p-8">
            <h3 className="mb-5 font-display text-xl font-normal text-jade-800">Your review</h3>
            <ReviewForm productId={productId} onSuccess={handleReviewSubmitted} onCancel={() => setShowForm(false)} />
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );

  if (status === 'loading') {
    return (
      <div className="mx-auto max-w-3xl space-y-4" aria-busy="true" aria-label="Loading reviews">
        <div className="sf-skeleton h-24" />
        <div className="sf-skeleton h-16" />
      </div>
    );
  }

  if (status === 'failed') {
    return (
      <div className="py-10 text-center">
        <p className="text-ink-muted">The reviews could not be loaded.</p>
        <button type="button" onClick={reload} className="sf-link mt-3">
          Try again
        </button>
      </div>
    );
  }

  if (summary.count === 0 && reviews.length === 0) {
    return (
      <div className="mx-auto max-w-xl py-6 text-center">
        <div className="mb-4 flex justify-center gap-1.5" aria-hidden="true">
          {STARS.map((star) => (
            <Star key={star} className="h-5 w-5 text-gilt-300" strokeWidth={1.25} />
          ))}
        </div>
        <h3 className="font-display text-2xl font-normal text-jade-800">No reviews yet</h3>
        <p className="mx-auto mt-2 max-w-sm text-ink-muted">Have you worn this piece? Tell others how it looks and feels.</p>
        <div className="mt-6">{writeAction}</div>
        {form}
      </div>
    );
  }

  return (
    <div>
      <div className="grid items-center gap-8 border-y border-rule py-8 md:grid-cols-[auto_1fr_auto] md:gap-12">
        <div className="text-center md:text-left">
          <p className="font-display text-5xl leading-none text-jade-800">{summary.average.toFixed(1)}</p>
          <div className="mt-3 flex justify-center md:justify-start">
            <Rating value={summary.average} size="md" />
          </div>
          <p className="mt-2 text-sm text-ink-muted">
            {summary.count} {summary.count === 1 ? 'review' : 'reviews'}
          </p>
        </div>

        <ul className="space-y-2" aria-label="Reviews by stars">
          {STARS.map((star) => {
            const count = summary.distribution[star] ?? 0;
            const share = summary.count ? Math.round((count / summary.count) * 100) : 0;
            return (
              <li key={star} className="flex items-center gap-3 text-sm">
                <span className="flex w-8 items-center gap-1 text-ink-muted">
                  {star}
                  <Star className="h-3.5 w-3.5 fill-gilt-500 text-gilt-500" aria-hidden="true" />
                </span>
                <span className="h-1.5 flex-1 overflow-hidden bg-ivory-deep" aria-hidden="true">
                  <span className="block h-full bg-gilt-500" style={{ width: `${share}%` }} />
                </span>
                <span className="w-8 text-right tabular-nums text-ink-muted">
                  {count}
                  <span className="sr-only">
                    {' '}
                    {count === 1 ? 'review' : 'reviews'} with {star} {star === 1 ? 'star' : 'stars'}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>

        <div className="text-center md:text-right">{writeAction}</div>
      </div>

      {form}

      <div className="mt-6">
        {reviews.map((review) => (
          <ReviewCard key={review._id} review={review} onHelpful={reload} />
        ))}
      </div>

      {hasMore && (
        <div className="mt-8 text-center">
          <button type="button" onClick={loadMore} disabled={loadingMore} className="sf-btn sf-btn-line sf-btn-sm">
            {loadingMore ? 'Loading…' : 'More reviews'}
          </button>
        </div>
      )}
    </div>
  );
}
