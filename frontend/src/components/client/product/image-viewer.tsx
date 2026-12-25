'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import { ChevronLeft, ChevronRight, Minus, Plus, X } from 'lucide-react';
import { loaderFor } from '@/lib/image-loader';

interface ImageViewerProps {
  readonly images: string[];
  readonly productName: string;
  readonly startIndex: number;
  /** Called with the photo shown last, so the gallery can show the same one. */
  readonly onClose: (index: number) => void;
}

const ICON = { strokeWidth: 1.4, 'aria-hidden': true } as const;
const MIN = 1;
const MAX = 4;
const STEP = 2.5;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const roundButton =
  'flex h-11 w-11 items-center justify-center rounded-full border border-gilt-500/60 bg-jade-950/60 text-gilt-300 transition-colors hover:bg-gilt-500 hover:text-jade-900 disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-gilt-300';

interface View {
  scale: number;
  x: number;
  y: number;
}
const FIT: View = { scale: 1, x: 0, y: 0 };

/**
 * The product's photos full screen, on night emerald: each fits the screen (nothing to scroll),
 * and the page behind cannot scroll while it is open. Built for the gestures shoppers try first
 * (Baymard: pinch and double-tap must zoom; 40% of mobile sites failed them):
 *   - touch: swipe for the next photo, pinch to zoom, double-tap to zoom in or out, drag to look
 *     around a zoomed photo;
 *   - mouse: click to zoom in at that spot and again to zoom out, the wheel zooms around the
 *     pointer, drag to look around;
 *   - keyboard: arrows for the next photo, + and - to zoom, 0 to fit, Escape to close.
 * It is a modal dialog: focus starts on Close, stays inside, and returns to what opened it.
 * Photos change without sliding for a visitor who asks for reduced motion.
 */
export function ImageViewer({ images, productName, startIndex, onClose }: ImageViewerProps) {
  const [index, setIndex] = useState(startIndex);
  const [view, setView] = useState<View>(FIT);
  // The horizontal drag of a swipe in progress (px), for the photos to follow the finger
  const [swipe, setSwipe] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // The view as handlers see it between renders (kept in step with the state below)
  const viewRef = useRef<View>(FIT);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{
    kind: 'pan' | 'pinch' | 'swipe' | null;
    startX: number;
    startY: number;
    startView: View;
    startDist: number;
    startMid: { x: number; y: number };
    startedAt: number;
    moved: boolean;
  }>({ kind: null, startX: 0, startY: 0, startView: FIT, startDist: 1, startMid: { x: 0, y: 0 }, startedAt: 0, moved: false });
  const lastTap = useRef<{ at: number; x: number; y: number } | null>(null);
  const count = images.length;

  const close = useCallback(() => onClose(index), [onClose, index]);

  /** Keeps a zoomed photo covering the stage: it cannot be dragged off screen. */
  const bounded = useCallback((next: View): View => {
    const stage = stageRef.current?.getBoundingClientRect();
    const scale = clamp(next.scale, MIN, MAX);
    if (!stage || scale <= 1) return FIT;
    const maxX = ((scale - 1) * stage.width) / 2;
    const maxY = ((scale - 1) * stage.height) / 2;
    return { scale, x: clamp(next.x, -maxX, maxX), y: clamp(next.y, -maxY, maxY) };
  }, []);

  /** Zooms to `scale`, keeping the photo point under (clientX, clientY) where it is. */
  const zoomAt = useCallback(
    (scale: number, clientX?: number, clientY?: number) => {
      const stage = stageRef.current?.getBoundingClientRect();
      const current = viewRef.current;
      if (!stage) return;
      const px = (clientX ?? stage.left + stage.width / 2) - (stage.left + stage.width / 2);
      const py = (clientY ?? stage.top + stage.height / 2) - (stage.top + stage.height / 2);
      const target = clamp(scale, MIN, MAX);
      // The point under the pointer, in the unzoomed photo's coordinates
      const ux = (px - current.x) / current.scale;
      const uy = (py - current.y) / current.scale;
      setView(bounded({ scale: target, x: px - ux * target, y: py - uy * target }));
    },
    [bounded]
  );

  const go = useCallback(
    (step: number) => {
      if (count < 2) return;
      setIndex((i) => (i + step + count) % count);
      setView(FIT);
    },
    [count]
  );

  // The page behind stays still: no scrolling, no pull-to-refresh, while the viewer is open
  useEffect(() => {
    const html = document.documentElement;
    const before = { overflow: html.style.overflow, overscroll: html.style.overscrollBehavior };
    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    return () => {
      html.style.overflow = before.overflow;
      html.style.overscrollBehavior = before.overscroll;
      opener?.focus();
    };
  }, []);

  // Keys, and focus kept inside the dialog
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      } else if (event.key === 'ArrowRight') {
        go(1);
      } else if (event.key === 'ArrowLeft') {
        go(-1);
      } else if (event.key === '+' || event.key === '=') {
        zoomAt(viewRef.current.scale * 1.5);
      } else if (event.key === '-') {
        zoomAt(viewRef.current.scale / 1.5);
      } else if (event.key === '0') {
        setView(FIT);
      } else if (event.key === 'Tab') {
        const focusable = dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled])');
        if (!focusable || focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        } else if (!dialogRef.current?.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close, go, zoomAt]);

  // The wheel zooms around the pointer (a non-passive listener, so the page never scrolls)
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomAt(viewRef.current.scale * Math.exp(-event.deltaY * 0.0025), event.clientX, event.clientY);
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const distance = () => {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  };
  const midpoint = () => {
    const [a, b] = [...pointers.current.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A pointer the browser no longer tracks: the gesture still works without capture
    }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const g = gesture.current;
    if (pointers.current.size === 2) {
      g.kind = 'pinch';
      g.startDist = distance();
      g.startMid = midpoint();
      g.startView = viewRef.current;
      g.moved = true;
      setSwipe(0);
    } else if (pointers.current.size === 1) {
      g.kind = viewRef.current.scale > 1 ? 'pan' : 'swipe';
      g.startX = event.clientX;
      g.startY = event.clientY;
      g.startView = viewRef.current;
      g.startedAt = performance.now();
      g.moved = false;
      setDragging(true);
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const g = gesture.current;
    const dx = event.clientX - g.startX;
    const dy = event.clientY - g.startY;
    if (Math.hypot(dx, dy) > 8) g.moved = true;
    if (g.kind === 'pinch' && pointers.current.size >= 2) {
      const stage = stageRef.current?.getBoundingClientRect();
      if (!stage) return;
      const cx = stage.left + stage.width / 2;
      const cy = stage.top + stage.height / 2;
      const mid = midpoint();
      const scale = clamp((g.startView.scale * distance()) / g.startDist, MIN, MAX);
      // The photo point that was under the fingers stays under them
      const ux = (g.startMid.x - cx - g.startView.x) / g.startView.scale;
      const uy = (g.startMid.y - cy - g.startView.y) / g.startView.scale;
      setView(bounded({ scale, x: mid.x - cx - ux * scale, y: mid.y - cy - uy * scale }));
    } else if (g.kind === 'pan') {
      setView(bounded({ scale: g.startView.scale, x: g.startView.x + dx, y: g.startView.y + dy }));
    } else if (g.kind === 'swipe' && count > 1) {
      setSwipe(dx);
    }
  };

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.delete(event.pointerId);
    const g = gesture.current;
    if (pointers.current.size > 0) {
      // One finger left after a pinch: carry on as a pan from here
      const [rest] = [...pointers.current.values()];
      g.kind = viewRef.current.scale > 1 ? 'pan' : null;
      g.startX = rest.x;
      g.startY = rest.y;
      g.startView = viewRef.current;
      return;
    }
    setDragging(false);
    const dx = event.clientX - g.startX;
    const quick = performance.now() - g.startedAt < 300;
    if (g.kind === 'swipe' && g.moved) {
      if (Math.abs(dx) > 60 || (quick && Math.abs(dx) > 30)) go(dx < 0 ? 1 : -1);
      setSwipe(0);
    } else if (!g.moved && g.kind !== 'pinch') {
      // A tap or click
      if (event.pointerType === 'mouse') {
        if (viewRef.current.scale > 1) setView(FIT);
        else zoomAt(STEP, event.clientX, event.clientY);
      } else {
        const now = performance.now();
        const last = lastTap.current;
        if (last && now - last.at < 320 && Math.hypot(event.clientX - last.x, event.clientY - last.y) < 30) {
          lastTap.current = null;
          if (viewRef.current.scale > 1) setView(FIT);
          else zoomAt(STEP, event.clientX, event.clientY);
        } else {
          lastTap.current = { at: now, x: event.clientX, y: event.clientY };
        }
      }
      setSwipe(0);
    } else {
      setSwipe(0);
    }
    g.kind = null;
  };

  const zoomed = view.scale > 1.01;

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${productName}, photo ${index + 1} of ${count}`}
      className="sf on-jade fixed inset-0 z-[70] flex h-[100dvh] flex-col bg-jade-950 text-ivory"
      data-testid="image-viewer"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 sm:px-5">
        <p className="min-w-0 truncate font-display text-base text-ivory sm:text-lg">{productName}</p>
        <div className="flex shrink-0 items-center gap-2">
          <span className="font-label text-xs tracking-[0.16em] text-jade-200 tabular-nums" aria-live="polite">
            {index + 1} / {count}
          </span>
          <button
            ref={closeRef}
            type="button"
            onClick={close}
            aria-label="Close enlarged image"
            className={roundButton}
          >
            <X className="h-5 w-5" {...ICON} />
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        className={`relative min-h-0 flex-1 touch-none select-none overflow-hidden ${zoomed ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        data-testid="image-viewer-stage"
        data-scale={view.scale.toFixed(2)}
      >
        <div
          className={`absolute inset-0 ${dragging ? '' : 'motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.16,1,0.3,1)]'}`}
          style={{ transform: `translate3d(${swipe}px, 0, 0)` }}
        >
          <div
            className={`absolute inset-0 ${dragging ? '' : 'motion-safe:transition-transform motion-safe:duration-200'}`}
            style={{ transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`, transformOrigin: 'center center' }}
          >
            <Image
              key={images[index]}
              src={images[index] || '/placeholder-product.jpg'}
              loader={loaderFor(images[index])}
              alt={`${productName} - Image ${index + 1}, enlarged`}
              fill
              // Full width at the screen's pixel density: sharp when zoomed in
              sizes="100vw"
              quality={90}
              draggable={false}
              className="pointer-events-none object-contain"
            />
          </div>
        </div>
      </div>

      <div className="shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-5">
        <div className="flex items-center justify-center gap-3">
          <button type="button" onClick={() => go(-1)} disabled={count < 2} aria-label="Previous enlarged image" className={roundButton}>
            <ChevronLeft className="h-5 w-5" {...ICON} />
          </button>
          <button type="button" onClick={() => zoomAt(view.scale / 1.5)} disabled={!zoomed} aria-label="Zoom out" className={roundButton}>
            <Minus className="h-5 w-5" {...ICON} />
          </button>
          <button type="button" onClick={() => zoomAt(view.scale * 1.5)} disabled={view.scale >= MAX - 0.01} aria-label="Zoom in" className={roundButton}>
            <Plus className="h-5 w-5" {...ICON} />
          </button>
          <button type="button" onClick={() => go(1)} disabled={count < 2} aria-label="Next enlarged image" className={roundButton}>
            <ChevronRight className="h-5 w-5" {...ICON} />
          </button>
        </div>
        <p className="mt-2 text-center text-xs text-jade-200">
          <span className="pointer-coarse:hidden">Click to zoom, drag to look around, arrows for the next photo</span>
          <span className="hidden pointer-coarse:inline">Pinch or double-tap to zoom, swipe for the next photo</span>
        </p>
      </div>
    </div>,
    document.body
  );
}
