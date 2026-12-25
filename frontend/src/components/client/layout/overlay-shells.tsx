'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search, X } from 'lucide-react';
import { markShellShown } from './lazy-overlay';
import { rememberSearch } from '@/lib/recent-searches';

/**
 * Stand-ins for the bag drawer, phone menu and search dialog, drawn in the frame after a tap while
 * the real overlay's code is still downloading (a slow phone that tapped before the code was
 * fetched, or whose first render of it is slow). They are plain markup with CSS motion, part of
 * the header's own code. The real overlay replaces the shell in place and carries on its opening
 * motion from where the shell had got to.
 */

interface ShellProps {
  readonly label: string;
  readonly onClose: () => void;
  readonly failed: boolean;
  readonly side: 'right' | 'left' | 'top';
  readonly children: React.ReactNode;
}

const PANEL = {
  right: 'inset-y-0 right-0 w-full sm:max-w-md slide-in-from-right',
  left: 'inset-y-0 left-0 w-[86%] max-w-sm slide-in-from-left',
  top: 'left-1/2 top-[8vh] w-[calc(100%-1.5rem)] -translate-x-1/2 border border-gilt-500 sm:max-w-2xl fade-in-0 zoom-in-95',
} as const;

/** What had focus before a shell took it: the real overlay gives focus back there on closing. */
let openerBeforeShell: HTMLElement | null = null;

/**
 * Where an overlay should send focus when it closes, given what had focus when it opened: the
 * element before the shell when the shell had it (the shell is gone by then).
 */
export function returnFocusTarget(active: Element | null): HTMLElement | null {
  // The shell may already be gone (focus fell back to the body) when the real overlay mounts
  const fromShell = active instanceof HTMLElement && (active.closest('[data-overlay-shell]') || active === document.body);
  if (fromShell && openerBeforeShell?.isConnected) {
    const opener = openerBeforeShell;
    openerBeforeShell = null;
    return opener;
  }
  return active instanceof HTMLElement ? active : null;
}

function Shell({ label, onClose, failed, side, children }: ShellProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    markShellShown();
    const active = document.activeElement;
    if (active instanceof HTMLElement && !active.closest('[data-overlay-shell]')) openerBeforeShell = active;
    // Focus goes into the shell (its own field keeps it when it took it already)
    if (!panelRef.current?.contains(document.activeElement)) panelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      // Focus stays in the shell (it is a dialog) until the real overlay takes over
      const panel = panelRef.current;
      if (event.key === 'Tab' && panel) {
        event.preventDefault();
        const stops = [...panel.querySelectorAll<HTMLElement>('a[href], button, input')];
        if (stops.length === 0) return panel.focus();
        const at = stops.indexOf(document.activeElement as HTMLElement);
        const next = event.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : (at + 1) % stops.length;
        stops[next].focus();
      }
    };
    globalThis.window.addEventListener('keydown', onKey);
    return () => globalThis.window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="sf fixed inset-0 z-50" data-overlay-shell={side}>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/50 animate-in fade-in-0 motion-reduce:animate-none!"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-busy={!failed}
        tabIndex={-1}
        className={`absolute flex flex-col bg-ivory shadow-lg outline-none animate-in duration-[250ms] ease-out motion-reduce:animate-none! ${PANEL[side]}`}
      >
        {children}
        {failed && (
          <p role="alert" className="px-6 py-4 text-sm text-ruby">
            This did not load. Check your connection and try again.
          </p>
        )}
      </div>
    </div>
  );
}

function Rows({ count }: { readonly count: number }) {
  return (
    <ul aria-hidden="true" className="divide-y divide-rule">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="flex gap-4 py-5">
          <span className="sf-skeleton h-[100px] w-20 shrink-0 rounded-t-full" />
          <span className="flex-1 space-y-2 pt-1">
            <span className="sf-skeleton block h-4 w-3/4" />
            <span className="sf-skeleton block h-3 w-1/3" />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function BagShell({ count, onClose, failed }: { readonly count: number; readonly onClose: () => void; readonly failed: boolean }) {
  return (
    <Shell label="Your bag" side="right" onClose={onClose} failed={failed}>
      <div className="border-b border-rule px-6 pb-5 pt-7">
        <p className="font-display text-[1.75rem] text-jade-800">
          Your bag
          <span className="ml-2 font-body text-sm text-ink-muted">
            ({count} {count === 1 ? 'piece' : 'pieces'})
          </span>
        </p>
      </div>
      <div className="flex-1 overflow-hidden px-6 py-4">
        <Rows count={Math.min(count, 4)} />
      </div>
      {/* The bag page works without the drawer's code: a way on even if it never arrives */}
      <div className="border-t border-rule bg-paper px-6 pb-6 pt-5">
        <Link href="/cart" className="sf-btn sf-btn-jade w-full" onClick={onClose}>
          View bag
        </Link>
      </div>
    </Shell>
  );
}

export function MenuShell({ onClose, failed }: { readonly onClose: () => void; readonly failed: boolean }) {
  return (
    <Shell label="Menu" side="left" onClose={onClose} failed={failed}>
      <div className="sf-jade on-jade px-6 pb-6 pt-7">
        <p className="font-display text-[1.9rem] font-medium leading-none text-gilt-300">Vasukriti</p>
        <p className="sf-caps mt-1.5 text-[0.6rem] tracking-[0.5em] text-gilt-500">Jewels</p>
      </div>
      <div className="space-y-4 px-6 py-6" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className="sf-skeleton block h-6 w-2/3" />
        ))}
      </div>
    </Shell>
  );
}

/** What was typed into the search shell, for the real dialog to start from. */
export const searchDraft = { value: '' };

export function SearchShell({ onClose, failed }: { readonly onClose: () => void; readonly failed: boolean }) {
  const router = useRouter();
  useEffect(() => {
    searchDraft.value = '';
  }, []);
  // Enter searches at once, as the real dialog does: the results page needs none of its code
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const query = searchDraft.value.trim();
    if (!query) return;
    searchDraft.value = '';
    rememberSearch(query);
    onClose();
    router.push(`/search?q=${encodeURIComponent(query)}`);
  };
  return (
    <Shell label="Search the shop" side="top" onClose={onClose} failed={failed}>
      <form role="search" onSubmit={submit} className="relative border-b border-rule">
        <Search className="absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
        <input
          type="search"
          autoFocus
          defaultValue=""
          onChange={(event) => {
            searchDraft.value = event.target.value;
          }}
          placeholder="Search for jewelry..."
          aria-label="Search for jewellery"
          enterKeyHint="search"
          className="w-full bg-transparent py-5 pl-14 pr-14 font-display text-xl text-jade-800 placeholder:font-body placeholder:text-base focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        <button type="button" onClick={onClose} aria-label="Close search" className="absolute right-4 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-jade-800">
          <X className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
        </button>
      </form>
      <div className="h-40" />
    </Shell>
  );
}
