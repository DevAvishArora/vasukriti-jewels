'use client';

import { startTransition, useCallback, useEffect, useState, useSyncExternalStore } from 'react';

/**
 * Code for an overlay (bag drawer, phone menu, search dialog) that is not part of the page's
 * first download, yet opens at once when asked:
 *   - `preload()` fetches it; the header calls it when the page has loaded and is idle, and when
 *     the pointer or focus reaches the button that opens it;
 *   - `useModule(wanted)` gives the module synchronously when it is already loaded (no suspense,
 *     so the overlay renders in the same frame as the tap), and loads it when it is wanted but not
 *     there yet;
 *   - `useStage(open)` decides, for each opening, whether the real overlay or its shell is drawn.
 *     The first opening draws the shell in the frame after the tap and renders the real overlay
 *     in a transition behind it (its first render is the slow one: its code runs for the first
 *     time, over 100 ms on a mid-range phone), so the tap is answered at once even then; the same
 *     goes while its code is still downloading. Later openings draw the real overlay directly.
 */
export function lazyOverlay<T>(load: () => Promise<T>) {
  let loaded: T | null = null;
  let pending: Promise<T> | null = null;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const getSnapshot = () => loaded;
  const getServerSnapshot = () => null;

  const preload = (): Promise<T> => {
    pending ??= load().then(
      (mod) => {
        loaded = mod;
        for (const listener of listeners) listener();
        return mod;
      },
      (error: unknown) => {
        // A failed download (offline, a new deploy) is tried again on the next tap
        pending = null;
        throw error;
      }
    );
    return pending;
  };

  /** The module once loaded, else null; `failed` when the last load for this caller failed. */
  function useModule(wanted: boolean): { mod: T | null; failed: boolean } {
    // An external store, not a module variable read in render: the React Compiler would memoise that
    const mod = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (!wanted || mod) return;
      let active = true;
      preload().then(
        () => active && setFailed(false),
        () => active && setFailed(true)
      );
      return () => {
        active = false;
      };
    }, [wanted, mod]);
    return { mod, failed: failed && !mod };
  }

  /**
   * What to draw for an overlay that is `open` (or closing), `direct` when it was opened from the
   * keyboard: `mod` is the real overlay's module
   * once it may be drawn, `shell` whether its shell stands in now, and `fromShell` whether the
   * shell stood in for this opening (the real overlay then carries on the shell's opening motion,
   * see useContinueEntry). `failed` is true when its code could not be downloaded.
   */
  function useStage(open: boolean, direct = false): { mod: T | null; shell: boolean; fromShell: boolean; failed: boolean } {
    const { mod, failed } = useModule(open);
    const [mounted, setMounted] = useState(false);
    // Opened from the keyboard (`direct`) with the code at hand: the real overlay at once, so the
    // focus goes straight into it and a Tab can never fall between the shell and the overlay
    if (open && direct && mod !== null && !mounted) setMounted(true);
    useEffect(() => {
      if (!open || mounted) return;
      // Rendered behind the shell, once the shell's first frame is painted: a transition started
      // at once can keep the browser from painting until it is done
      let timer: ReturnType<typeof setTimeout> | undefined;
      const frame = requestAnimationFrame(() => {
        timer = setTimeout(() => startTransition(() => setMounted(true)), 0);
      });
      return () => {
        cancelAnimationFrame(frame);
        clearTimeout(timer);
      };
    }, [open, mounted]);
    const ready = mounted && mod !== null;
    const shell = open && !ready;
    const [fromShell, setFromShell] = useState(false);
    if (shell && !fromShell) setFromShell(true);
    if (!open && fromShell) setFromShell(false);
    return { mod: ready ? mod : null, shell, fromShell, failed };
  }

  /** Whether the code is here (for event handlers; render reads it through useModule). */
  const isLoaded = () => loaded !== null;

  return { preload, isLoaded, useModule, useStage };
}

/** When the last shell was drawn (performance.now()), for the real overlay to carry on from. */
let shellShownAt: number | null = null;

/** Called by a shell when it is drawn. */
export function markShellShown(): void {
  shellShownAt = performance.now();
}

/**
 * Carries on the opening motion where the shell had got to, when the real overlay replaces it:
 * the overlay's CSS animations (the panel's, and its backdrop's just before it) are moved on by
 * the time the shell has been showing, so the slide never starts again. Returns the ref for the
 * overlay's panel (a callback ref: the panel is portalled, and appears a render after its parent).
 */
export function useContinueEntry(fromShell: boolean): (el: HTMLElement | null) => void {
  return useCallback(
    (el: HTMLElement | null) => {
      if (!el || !fromShell || shellShownAt === null) return;
      const elapsed = performance.now() - shellShownAt;
      shellShownAt = null;
      const before = el.previousElementSibling;
      const backdrop = before instanceof HTMLElement && before.dataset.slot?.endsWith('-overlay') ? before : null;
      for (const node of backdrop ? [el, backdrop] : [el]) {
        for (const animation of node.getAnimations()) animation.currentTime = elapsed;
      }
    },
    [fromShell]
  );
}

/**
 * Runs `task` once the page has finished loading and the main thread is idle. Not at all for a
 * visitor who has asked to save data (Data Saver): their overlays load when they are opened.
 */
export function whenPageIdle(task: () => void): () => void {
  if (globalThis.window === undefined) return () => {};
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData) return () => {};
  let cancelled = false;
  let idleId: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    if (cancelled) return;
    if ('requestIdleCallback' in globalThis.window) {
      idleId = globalThis.window.requestIdleCallback(() => !cancelled && task(), { timeout: 3000 });
    } else {
      timer = setTimeout(() => !cancelled && task(), 1200);
    }
  };
  if (document.readyState === 'complete') run();
  else globalThis.window.addEventListener('load', run, { once: true });
  return () => {
    cancelled = true;
    globalThis.window.removeEventListener('load', run);
    if (idleId !== undefined) globalThis.window.cancelIdleCallback(idleId);
    if (timer) clearTimeout(timer);
  };
}

/** Props that start loading an overlay's code when the pointer or focus reaches its button. */
export function preloadOn(preload: () => Promise<unknown>) {
  const start = () => {
    preload().catch(() => {});
  };
  return { onPointerEnter: start, onPointerDown: start, onFocus: start };
}
