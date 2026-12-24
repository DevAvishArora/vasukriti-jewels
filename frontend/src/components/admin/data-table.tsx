'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { EmptyState, ErrorState } from './kit';

export interface Column<T> {
  readonly key: string;
  readonly header: ReactNode;
  readonly cell: (row: T) => ReactNode;
  /** Numbers and amounts are right-aligned. */
  readonly align?: 'left' | 'right' | 'center';
  readonly className?: string;
  /** Shown as the card's heading on a phone instead of as a labelled line. */
  readonly primary?: boolean;
  /** Left out of the phone card. */
  readonly hideOnMobile?: boolean;
  /** The row's actions: on a phone they sit at the foot of the card. */
  readonly actions?: boolean;
  /** The label on a phone card, when the header is not plain text. */
  readonly mobileLabel?: string;
}

export interface DataTableProps<T> {
  readonly columns: readonly Column<T>[];
  readonly rows: readonly T[];
  readonly rowKey: (row: T) => string;
  readonly loading?: boolean;
  /** A message when the list failed to load; shown with a retry button when onRetry is given. */
  readonly error?: string | null;
  readonly onRetry?: () => void;
  readonly empty: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode };
  readonly onRowClick?: (row: T) => void;
  /** Names the table for screen readers. */
  readonly label: string;
  readonly skeletonRows?: number;
}

const alignClass = (align?: 'left' | 'right' | 'center') =>
  align === 'right' ? 'adm-right' : align === 'center' ? 'adm-center' : undefined;

/**
 * The admin's list: a table with a sticky header from 768 px, and a card per row on a phone (the
 * primary column as the heading, the others as labelled lines, actions at the foot). Loading shows
 * skeleton rows, a failure an error with a retry, and an empty list says what to do next.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  error,
  onRetry,
  empty,
  onRowClick,
  label,
  skeletonRows = 6,
}: DataTableProps<T>) {
  if (error && !loading) return <ErrorState message={error} onRetry={onRetry} />;

  if (loading) {
    return (
      <div role="status" aria-label={`Loading ${label.toLowerCase()}`}>
        <div className="adm-table-wrap hidden md:block">
          <table className="adm-table">
            <thead>
              <tr>
                {columns.map((column) => (
                  <th key={column.key} scope="col" className={alignClass(column.align)}>
                    {column.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: skeletonRows }, (_, i) => (
                <tr key={i}>
                  {columns.map((column, c) => (
                    <td key={column.key}>
                      <span className="adm-skeleton" style={{ width: `${55 + ((i * 13 + c * 7) % 40)}%`, marginLeft: column.align === 'right' ? 'auto' : undefined }} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden">
          {Array.from({ length: Math.min(skeletonRows, 4) }, (_, i) => (
            <div key={i} className="adm-card-row grid gap-2">
              <span className="adm-skeleton" style={{ width: '60%', height: 14 }} />
              <span className="adm-skeleton" style={{ width: '85%' }} />
              <span className="adm-skeleton" style={{ width: '40%' }} />
            </div>
          ))}
        </div>
        <span className="sr-only">Loading…</span>
      </div>
    );
  }

  if (rows.length === 0) return <EmptyState {...empty} />;

  const primary = columns.find((column) => column.primary);
  const actions = columns.find((column) => column.actions);
  const lines = columns.filter((column) => !column.primary && !column.actions && !column.hideOnMobile);

  return (
    <>
      <div className="adm-table-wrap hidden md:block">
        <table className="adm-table" aria-label={label}>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.key} scope="col" className={cn(alignClass(column.align), column.className)}>
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                data-clickable={onRowClick ? 'true' : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
              >
                {columns.map((column) => (
                  <td key={column.key} className={cn(alignClass(column.align), column.className)}>
                    {column.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="md:hidden" aria-label={label}>
        {rows.map((row) => (
          <li
            key={rowKey(row)}
            className="adm-card-row"
            data-clickable={onRowClick ? 'true' : undefined}
            onClick={onRowClick ? () => onRowClick(row) : undefined}
          >
            {primary && <div className="min-w-0">{primary.cell(row)}</div>}
            {lines.length > 0 && (
              <dl className="adm-card-fields">
                {lines.map((column) => (
                  <div key={column.key} className="contents">
                    <dt>{column.mobileLabel ?? column.header}</dt>
                    <dd className={column.align === 'right' ? 'adm-num' : undefined}>{column.cell(row)}</dd>
                  </div>
                ))}
              </dl>
            )}
            {actions && (
              <div className="adm-card-actions" onClick={(event) => event.stopPropagation()}>
                {actions.cell(row)}
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
