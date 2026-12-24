'use client';

import { useEffect, useState } from 'react';
import { Check, MessageSquare, Star, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios';
import { errorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Field, FilterBar, PageHeader, Pagination, SearchField, StatusChip, formatDate, type Tone } from '@/components/admin/kit';
import { DataTable, type Column } from '@/components/admin/data-table';
import { useConfirm } from '@/components/admin/confirm';

interface Review {
  _id: string;
  product: {
    _id: string;
    name: string;
    images?: Array<{ url: string }>;
  } | null;
  user: {
    _id: string;
    fullName: string;
    email: string;
  } | null;
  rating: number;
  title: string;
  comment: string;
  status: 'pending' | 'approved' | 'rejected';
  isVerifiedPurchase: boolean;
  helpful: number;
  adminResponse?: {
    message: string;
    respondedBy: { fullName: string };
    respondedAt: string;
  };
  moderatedBy?: { fullName: string };
  moderatedAt?: string;
  rejectionReason?: string;
  createdAt: string;
}

interface Stats {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  averageRating: number | null;
}

const STATUS_TONE: Record<string, Tone> = { pending: 'warning', approved: 'success', rejected: 'danger' };
const STATUS_LABEL: Record<string, string> = { pending: 'Waiting', approved: 'Published', rejected: 'Rejected' };

function Stars({ rating }: Readonly<{ rating: number }>) {
  return (
    <span className="inline-flex items-center gap-1.5" title={`${rating} out of 5`}>
      <span className="inline-flex" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((star) => (
          <Star key={star} className={`h-3.5 w-3.5 ${star <= rating ? 'fill-gilt-500 text-gilt-700' : 'text-[#c9bfa9]'}`} strokeWidth={1.5} />
        ))}
      </span>
      <span className="adm-num text-xs font-bold">{rating}/5</span>
    </span>
  );
}

export default function ReviewsPage() {
  const confirm = useConfirm();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [ratingFilter, setRatingFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);

  // Dialogs
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [responseDialogOpen, setResponseDialogOpen] = useState(false);
  const [selectedReview, setSelectedReview] = useState<Review | null>(null);
  const [newStatus, setNewStatus] = useState<'approved' | 'rejected'>('approved');
  const [rejectionReason, setRejectionReason] = useState('');
  const [responseMessage, setResponseMessage] = useState('');
  const [responseError, setResponseError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    axiosInstance
      .get('/reviews/stats')
      .then((response) => active && setStats(response.data.data))
      .catch(() => {
        // The figures are a summary; the list below still works without them
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        setLoading(true);
        setError('');
        const params: Record<string, string | number> = { page: currentPage, limit: 20 };
        if (searchQuery.trim()) params.search = searchQuery.trim();
        if (statusFilter !== 'all') params.status = statusFilter;
        if (ratingFilter !== 'all') params.rating = ratingFilter;
        const response = await axiosInstance.get('/reviews', { params });
        if (!active) return;
        setReviews(response.data.data.reviews ?? []);
        setTotalPages(response.data.data.pagination?.pages ?? 1);
        setTotal(response.data.data.pagination?.total ?? response.data.data.reviews?.length ?? 0);
      } catch (err) {
        if (active) setError(errorMessage(err, 'Reviews could not be loaded'));
      } finally {
        if (active) setLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchQuery, statusFilter, ratingFilter, currentPage, reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);

  const openStatusDialog = (review: Review, status: 'approved' | 'rejected') => {
    setSelectedReview(review);
    setNewStatus(status);
    setRejectionReason('');
    setStatusDialogOpen(true);
  };

  const handleUpdateStatus = async () => {
    if (!selectedReview) return;
    try {
      setSaving(true);
      const payload: { status: string; rejectionReason?: string } = { status: newStatus };
      if (newStatus === 'rejected' && rejectionReason) payload.rejectionReason = rejectionReason;
      await axiosInstance.patch(`/reviews/${selectedReview._id}/status`, payload);
      toast.success(newStatus === 'approved' ? 'Review published' : 'Review rejected');
      setStatusDialogOpen(false);
      setSelectedReview(null);
      reload();
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to update review status'));
    } finally {
      setSaving(false);
    }
  };

  const openResponseDialog = (review: Review) => {
    setSelectedReview(review);
    setResponseMessage(review.adminResponse?.message || '');
    setResponseError('');
    setResponseDialogOpen(true);
  };

  const handleAddResponse = async () => {
    if (!selectedReview) return;
    if (!responseMessage.trim()) {
      setResponseError('Write a reply first.');
      return;
    }
    try {
      setSaving(true);
      await axiosInstance.patch(`/reviews/${selectedReview._id}/respond`, { message: responseMessage });
      toast.success('Reply saved');
      setResponseDialogOpen(false);
      setSelectedReview(null);
      setResponseMessage('');
      reload();
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to add response'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (review: Review) => {
    const ok = await confirm({
      title: 'Delete this review?',
      description: `“${review.title}” by ${review.user?.fullName ?? 'a customer'} is removed for good. To keep it off the shop but on record, reject it instead.`,
      confirmLabel: 'Delete review',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await axiosInstance.delete(`/reviews/${review._id}`);
      toast.success('Review deleted');
      reload();
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to delete review'));
    }
  };

  const columns: Column<Review>[] = [
    {
      key: 'review',
      header: 'Review',
      primary: true,
      cell: (review) => (
        <div className="min-w-[220px] max-w-[360px]">
          <p className="font-bold">{review.title}</p>
          <p className="line-clamp-2 text-sm text-ink-muted">{review.comment}</p>
          {review.adminResponse?.message && <p className="mt-1 text-xs text-jade-700">Replied</p>}
        </div>
      ),
    },
    { key: 'rating', header: 'Rating', cell: (review) => <Stars rating={review.rating} /> },
    {
      key: 'product',
      header: 'Product',
      cell: (review) => <span className="block max-w-[200px] truncate">{review.product?.name || 'Removed product'}</span>,
    },
    {
      key: 'customer',
      header: 'Customer',
      cell: (review) => (
        <div className="min-w-0">
          <p className="truncate">{review.user?.fullName || 'Removed account'}</p>
          {review.isVerifiedPurchase && <p className="text-xs text-ink-muted">Verified purchase</p>}
        </div>
      ),
    },
    { key: 'status', header: 'Status', cell: (review) => <StatusChip tone={STATUS_TONE[review.status] ?? 'neutral'}>{STATUS_LABEL[review.status] ?? review.status}</StatusChip> },
    { key: 'date', header: 'Written', hideOnMobile: true, cell: (review) => <span className="adm-nowrap text-sm">{formatDate(review.createdAt)}</span> },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      actions: true,
      align: 'right',
      cell: (review) => {
        const who = review.user?.fullName ?? 'customer';
        return (
          <div className="flex flex-wrap justify-end gap-1">
            {review.status === 'pending' && (
              <>
                <Button variant="outline" size="sm" aria-label={`Approve review by ${who}`} onClick={() => openStatusDialog(review, 'approved')}>
                  <Check aria-hidden="true" />
                  Approve
                </Button>
                <Button variant="ghost" size="sm" aria-label={`Reject review by ${who}`} onClick={() => openStatusDialog(review, 'rejected')}>
                  <X aria-hidden="true" />
                  <span className="md:sr-only xl:not-sr-only">Reject</span>
                </Button>
              </>
            )}
            {review.status === 'approved' && (
              <Button variant="ghost" size="sm" aria-label={`Respond to review by ${who}`} onClick={() => openResponseDialog(review)}>
                <MessageSquare aria-hidden="true" />
                <span className="md:sr-only xl:not-sr-only">Reply</span>
              </Button>
            )}
            <Button variant="ghost" size="sm" className="text-ruby hover:text-ruby" aria-label={`Delete review by ${who}`} onClick={() => handleDelete(review)}>
              <Trash2 aria-hidden="true" />
              <span className="md:sr-only">Delete</span>
            </Button>
          </div>
        );
      },
    },
  ];

  const filtered = Boolean(searchQuery.trim()) || statusFilter !== 'all' || ratingFilter !== 'all';
  const average = stats && stats.approved > 0 && typeof stats.averageRating === 'number' ? stats.averageRating.toFixed(1) : '—';

  return (
    <div>
      <PageHeader title="Reviews" description="New reviews wait here until you publish them. Published reviews show on the product page." />

      <section className="adm-panel mb-5" aria-label="Review summary">
        <div className="adm-kpis">
          {[
            { label: 'Waiting', value: stats?.pending, note: 'Need a decision' },
            { label: 'Published', value: stats?.approved, note: 'On product pages' },
            { label: 'Rejected', value: stats?.rejected, note: 'Kept off the shop' },
            { label: 'Average rating', value: stats ? average : undefined, note: stats ? `Of ${stats.approved} published review${stats.approved === 1 ? '' : 's'}` : '' },
          ].map((kpi) => (
            <div key={kpi.label} className="adm-kpi">
              <p className="adm-kpi-label">{kpi.label}</p>
              {kpi.value === undefined ? (
                <span className="adm-skeleton mt-3" style={{ height: 24, width: '40%' }} />
              ) : (
                <p className="adm-kpi-value">{kpi.value}</p>
              )}
              <p className="adm-kpi-note">{kpi.note || '\u00a0'}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="adm-panel">
        <FilterBar>
          <SearchField
            className="adm-grow"
            label="Search reviews by title or comment"
            placeholder="Search by title or comment..."
            value={searchQuery}
            onChange={(value) => {
              setSearchQuery(value);
              setCurrentPage(1);
            }}
          />
          <Select
            value={statusFilter}
            onValueChange={(value) => {
              setStatusFilter(value);
              setCurrentPage(1);
            }}
          >
            <SelectTrigger className="w-full sm:w-[160px]" aria-label="Status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any status</SelectItem>
              <SelectItem value="pending">Waiting</SelectItem>
              <SelectItem value="approved">Published</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={ratingFilter}
            onValueChange={(value) => {
              setRatingFilter(value);
              setCurrentPage(1);
            }}
          >
            <SelectTrigger className="w-full sm:w-[140px]" aria-label="Rating">
              <SelectValue placeholder="Rating" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any rating</SelectItem>
              <SelectItem value="5">5 stars</SelectItem>
              <SelectItem value="4">4 stars</SelectItem>
              <SelectItem value="3">3 stars</SelectItem>
              <SelectItem value="2">2 stars</SelectItem>
              <SelectItem value="1">1 star</SelectItem>
            </SelectContent>
          </Select>
        </FilterBar>
        <DataTable
          label="Reviews"
          columns={columns}
          rows={reviews}
          rowKey={(review) => review._id}
          loading={loading}
          error={error}
          onRetry={reload}
          empty={
            filtered
              ? { icon: <MessageSquare />, title: 'No reviews match', description: 'Try other words, or clear the filters.' }
              : { icon: <MessageSquare />, title: 'No reviews yet', description: 'Reviews customers write appear here for you to publish.' }
          }
        />
        <Pagination page={currentPage} totalPages={totalPages} onPage={setCurrentPage} total={loading ? undefined : total} noun={total === 1 ? 'review' : 'reviews'} />
      </section>

      <Dialog open={statusDialogOpen} onOpenChange={setStatusDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{newStatus === 'approved' ? 'Publish this review?' : 'Reject this review?'}</DialogTitle>
            <DialogDescription>
              {newStatus === 'approved'
                ? 'It will show on the product page straight away.'
                : 'It stays on record here but is never shown in the shop.'}
            </DialogDescription>
          </DialogHeader>
          {selectedReview && (
            <div className="border border-[var(--adm-line)] bg-[var(--adm-sunken)] p-3">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <Stars rating={selectedReview.rating} />
                <span className="font-bold">{selectedReview.title}</span>
              </div>
              <p className="text-sm text-ink-muted">{selectedReview.comment}</p>
            </div>
          )}
          {newStatus === 'rejected' && (
            <Field label="Reason (optional)" htmlFor="reason" help="For your own records.">
              <Textarea id="reason" value={rejectionReason} onChange={(e) => setRejectionReason(e.target.value)} placeholder="e.g. Not about the product" rows={3} />
            </Field>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => setStatusDialogOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={handleUpdateStatus} variant={newStatus === 'approved' ? 'default' : 'destructive'} disabled={saving}>
              {newStatus === 'approved' ? 'Approve and publish' : 'Reject review'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={responseDialogOpen} onOpenChange={setResponseDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Reply to review</DialogTitle>
            <DialogDescription>Your reply shows under the review on the product page.</DialogDescription>
          </DialogHeader>
          {selectedReview && (
            <div className="grid gap-4">
              <div className="border border-[var(--adm-line)] bg-[var(--adm-sunken)] p-3">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <Stars rating={selectedReview.rating} />
                  <span className="font-bold">{selectedReview.title}</span>
                </div>
                <p className="text-sm text-ink-muted">{selectedReview.comment}</p>
              </div>
              <Field label="Your reply" htmlFor="response" error={responseError || undefined}>
                <Textarea
                  id="response"
                  value={responseMessage}
                  onChange={(e) => {
                    setResponseMessage(e.target.value);
                    setResponseError('');
                  }}
                  placeholder="Write your reply to the customer..."
                  rows={4}
                  aria-invalid={responseError ? true : undefined}
                />
              </Field>
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => setResponseDialogOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={handleAddResponse} disabled={saving}>
              Save reply
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
