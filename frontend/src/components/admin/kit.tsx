'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { AlertTriangle, ArrowLeft, ChevronLeft, ChevronRight, Inbox, RotateCcw, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * The admin panel's building blocks (DESIGN.md, "Admin panel"): one page header, panel, filters
 * bar, status chip, pagination, form section and save bar, so every screen reads the same way.
 * Their look is in app/admin/admin.css.
 */

/* ---------- Formatting ---------- */

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const inrPaise = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ₹1,23,456 (whole rupees), or ₹1,23,456.50 when `paise` is set. A missing amount shows as ₹0. */
export function formatINR(amount: number | null | undefined, paise = false): string {
  const value = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  return (paise ? inrPaise : inr).format(value);
}

const dateFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTimeFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** 25 Dec 2026 (or with the time), or an em dash when there is no valid date. */
export function formatDate(value: string | number | Date | null | undefined, withTime = false): string {
  if (value === null || value === undefined || value === '') return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return (withTime ? dateTimeFormat : dateFormat).format(date);
}

/* ---------- Page header ---------- */

export function PageHeader({
  title,
  description,
  back,
  actions,
}: Readonly<{
  title: ReactNode;
  description?: ReactNode;
  back?: { href: string; label: string };
  actions?: ReactNode;
}>) {
  return (
    <header className="adm-page-header">
      <div>
        {back && (
          <Link href={back.href} className="adm-back">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {back.label}
          </Link>
        )}
        <h1 className="adm-title">{title}</h1>
        {description && <p className="adm-desc">{description}</p>}
      </div>
      {actions && <div className="adm-actions">{actions}</div>}
    </header>
  );
}

/* ---------- Panels ---------- */

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
  flush = false,
  id,
}: Readonly<{
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  /** No padding around the body (tables, lists that run to the edge). */
  flush?: boolean;
  id?: string;
}>) {
  return (
    <section className={cn('adm-panel', className)} aria-labelledby={title && id ? `${id}-title` : undefined} id={id}>
      {(title || actions) && (
        <div className="adm-panel-head">
          <div className="min-w-0">
            {title && (
              <h2 className="adm-panel-title" id={id ? `${id}-title` : undefined}>
                {title}
              </h2>
            )}
            {description && <p className="adm-section-desc">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn(!flush && 'adm-panel-body', bodyClassName)}>{children}</div>
    </section>
  );
}

/** The row of search and filters above a list. */
export function FilterBar({ children, className }: Readonly<{ children: ReactNode; className?: string }>) {
  return <div className={cn('adm-filters', className)}>{children}</div>;
}

/** A search field with its icon; `label` names it for screen readers. */
export function SearchField({
  value,
  onChange,
  placeholder,
  label,
  onSubmit,
  className,
}: Readonly<{
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
  onSubmit?: () => void;
  className?: string;
}>) {
  return (
    <div className={cn('adm-search', className)}>
      <Search aria-hidden="true" />
      <Input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && onSubmit) {
            event.preventDefault();
            onSubmit();
          }
        }}
      />
    </div>
  );
}

/* ---------- Status ---------- */

export type Tone = 'success' | 'info' | 'progress' | 'warning' | 'danger' | 'neutral';

/** A status as a label with a coloured dot; warning and danger also differ in shape. */
export function StatusChip({ tone, children, className }: Readonly<{ tone: Tone; children: ReactNode; className?: string }>) {
  return (
    <span className={cn('adm-chip', className)} data-tone={tone}>
      {children}
    </span>
  );
}

const ORDER_TONES: Record<string, Tone> = {
  pending: 'warning',
  confirmed: 'info',
  processing: 'info',
  shipped: 'progress',
  delivered: 'success',
  cancelled: 'danger',
  refunded: 'neutral',
};
const PAYMENT_TONES: Record<string, Tone> = {
  pending: 'warning',
  awaiting_payment: 'warning',
  completed: 'success',
  paid: 'success',
  failed: 'danger',
  refunded: 'neutral',
};

/** "awaiting_payment" → "Awaiting payment". */
export function humanise(value: string | null | undefined): string {
  if (!value) return '—';
  const text = value.replace(/[_-]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function OrderStatusChip({ status }: Readonly<{ status: string | null | undefined }>) {
  return <StatusChip tone={ORDER_TONES[status ?? ''] ?? 'neutral'}>{humanise(status)}</StatusChip>;
}

export function PaymentStatusChip({ status }: Readonly<{ status: string | null | undefined }>) {
  return <StatusChip tone={PAYMENT_TONES[status ?? ''] ?? 'neutral'}>{humanise(status)}</StatusChip>;
}

/** In stock, Low stock (at or under `lowAt`) or Out of stock, with the count. */
export function StockChip({ stock, lowAt = 5 }: Readonly<{ stock: number | null | undefined; lowAt?: number }>) {
  const count = typeof stock === 'number' ? stock : 0;
  if (count <= 0) return <StatusChip tone="danger">Out of stock</StatusChip>;
  if (count <= lowAt) return <StatusChip tone="warning">Low: {count}</StatusChip>;
  return <StatusChip tone="success">In stock: {count}</StatusChip>;
}

export function ActiveChip({ active, activeLabel = 'Active', inactiveLabel = 'Inactive' }: Readonly<{ active: boolean; activeLabel?: string; inactiveLabel?: string }>) {
  return <StatusChip tone={active ? 'success' : 'neutral'}>{active ? activeLabel : inactiveLabel}</StatusChip>;
}

/* ---------- States ---------- */

export function EmptyState({
  icon,
  title,
  description,
  action,
}: Readonly<{ icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode }>) {
  return (
    <div className="adm-state" role="status">
      <span className="adm-state-icon" aria-hidden="true">
        {icon ?? <Inbox />}
      </span>
      <p className="adm-state-title">{title}</p>
      {description && <p className="adm-state-text">{description}</p>}
      {action}
    </div>
  );
}

export function ErrorState({
  title = 'This could not be loaded',
  message,
  onRetry,
}: Readonly<{ title?: string; message?: string; onRetry?: () => void }>) {
  return (
    <div className="adm-state" data-tone="error" role="alert">
      <span className="adm-state-icon" aria-hidden="true">
        <AlertTriangle />
      </span>
      <p className="adm-state-title">{title}</p>
      {message && <p className="adm-state-text">{message}</p>}
      {onRetry && (
        <Button variant="outline" onClick={onRetry}>
          <RotateCcw aria-hidden="true" />
          Try again
        </Button>
      )}
    </div>
  );
}

/** Placeholder lines while a panel loads. */
export function SkeletonLines({ lines = 4, label = 'Loading' }: Readonly<{ lines?: number; label?: string }>) {
  return (
    <div className="grid gap-3 py-2" role="status" aria-label={label}>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="adm-skeleton" style={{ width: `${92 - ((i * 17) % 40)}%` }} />
      ))}
    </div>
  );
}

/** A whole page loading: header line, then a panel of lines. */
export function PageSkeleton({ label = 'Loading' }: Readonly<{ label?: string }>) {
  return (
    <div role="status" aria-label={label}>
      <span className="adm-skeleton mb-3" style={{ height: 28, width: 220 }} />
      <span className="adm-skeleton mb-8" style={{ height: 12, width: 320, maxWidth: '80%' }} />
      <div className="adm-panel adm-panel-body">
        <SkeletonLines lines={6} label={label} />
      </div>
    </div>
  );
}

/* ---------- Pagination ---------- */

export function Pagination({
  page,
  totalPages,
  onPage,
  total,
  noun = 'items',
}: Readonly<{ page: number; totalPages: number; onPage: (page: number) => void; total?: number; noun?: string }>) {
  if (totalPages <= 1 && total === undefined) return null;
  return (
    <nav className="adm-pagination" aria-label="Pagination">
      <span>
        {total !== undefined && (
          <>
            <span className="adm-num">{total.toLocaleString('en-IN')}</span> {noun}
            {totalPages > 1 && ' · '}
          </>
        )}
        {totalPages > 1 && (
          <>
            Page <span className="adm-num">{page}</span> of <span className="adm-num">{totalPages}</span>
          </>
        )}
      </span>
      {totalPages > 1 && (
        <span className="flex gap-2">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
            <ChevronLeft aria-hidden="true" />
            Previous
          </Button>
          <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
            Next
            <ChevronRight aria-hidden="true" />
          </Button>
        </span>
      )}
    </nav>
  );
}

/* ---------- Forms ---------- */

/** A titled group of fields; on a desktop the title sits beside the fields. */
export function FormSection({
  title,
  description,
  children,
  className,
}: Readonly<{ title: string; description?: ReactNode; children: ReactNode; className?: string }>) {
  return (
    <section className={cn('adm-form-section', className)}>
      <div>
        <h2 className="adm-form-section-title">{title}</h2>
        {description && <p className="adm-section-desc">{description}</p>}
      </div>
      <div className="adm-fields">{children}</div>
    </section>
  );
}

/** A label, its control, and a help line or an inline error (announced, and tied to the control by id). */
export function Field({
  label,
  htmlFor,
  required,
  help,
  error,
  children,
  className,
}: Readonly<{
  label: ReactNode;
  htmlFor?: string;
  required?: boolean;
  help?: ReactNode;
  error?: string | null;
  children: ReactNode;
  className?: string;
}>) {
  return (
    <div className={cn('adm-field', className)}>
      <label htmlFor={htmlFor} data-slot="label" className="flex items-center gap-1 text-sm leading-none select-none">
        {label}
        {/* Part of the name ("Price *"), as the e2e tests and screen readers both read it */}
        {required && <span className="adm-required"> *</span>}
      </label>
      {children}
      {error ? (
        <p className="adm-error-text" id={htmlFor ? `${htmlFor}-error` : undefined} role="alert">
          {error}
        </p>
      ) : (
        help && (
          <p className="adm-help" id={htmlFor ? `${htmlFor}-help` : undefined}>
            {help}
          </p>
        )
      )}
    </div>
  );
}

/** The bar that stays at the foot of a long form with its save and cancel actions. */
export function SaveBar({ note, children }: Readonly<{ note?: ReactNode; children: ReactNode }>) {
  return (
    <div className="adm-savebar">
      {note ? <p className="adm-savebar-note">{note}</p> : <span />}
      <div className="adm-savebar-actions">{children}</div>
    </div>
  );
}
