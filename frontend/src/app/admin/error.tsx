'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** A page of the panel failed to render: say so plainly and offer a way on. */
export default function AdminError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  useEffect(() => {
    console.error('Admin error:', error);
  }, [error]);

  return (
    <div className="grid min-h-[60vh] place-items-center">
      <div className="adm-panel w-full max-w-md">
        <div className="adm-state" data-tone="error" role="alert">
          <span className="adm-state-icon" aria-hidden="true">
            <AlertTriangle />
          </span>
          <h1 className="adm-title !text-2xl">Something went wrong</h1>
          <p className="adm-state-text">This page could not be shown. Your work elsewhere is safe; try again, or go back to the dashboard.</p>
          {error.message && <p className="mt-2 max-w-full break-words bg-[var(--adm-sunken)] px-3 py-2 text-left text-xs text-ink-muted">{error.message}</p>}
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button onClick={reset}>
              <RotateCcw aria-hidden="true" />
              Try again
            </Button>
            <Button variant="outline" asChild>
              <Link href="/admin">Go to the dashboard</Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
