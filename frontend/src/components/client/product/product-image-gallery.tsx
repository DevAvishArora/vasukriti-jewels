'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { loaderFor } from '@/lib/image-loader';
import { m, AnimatePresence } from 'framer-motion';
import { ChevronLeft, ChevronRight, Expand, X, Rotate3d, Images } from 'lucide-react';
import dynamic from 'next/dynamic';
import { canShow3D, textureUrl } from '@/components/emerald/three/texture-url';
import { SceneBoundary } from '@/components/emerald/three/scene-boundary';

// three.js loads only when the shopper asks to turn the piece
const ArchScene = dynamic(() => import('@/components/emerald/three/arch-scene'), { ssr: false });

interface ProductImageGalleryProps {
  readonly images: string[];
  readonly productName: string;
}

const ICON = { strokeWidth: 1.4, 'aria-hidden': true } as const;
const roundButton =
  'flex h-11 w-11 items-center justify-center rounded-full bg-ivory/95 text-jade-800 shadow-[0_8px_20px_-12px_rgb(6_28_21/0.7)] transition-[opacity,background-color] hover:bg-paper';

/**
 * The product's photographs (Emerald Darbar): the current one in a tall mehrab arch with a gold
 * hairline, arched thumbnails under it, an enlarged view, and, on devices that can draw it,
 * "Turn in 3D": the same photographs set in a gilded 3D arch the shopper turns by dragging or
 * with the arrow keys (the front shows the first photo, the back the second). The photographs
 * are never altered, so the piece looks as it does in the photo.
 */
export function ProductImageGallery({ images, productName }: ProductImageGalleryProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isZoomed, setIsZoomed] = useState(false);
  const [can3D, setCan3D] = useState(false);
  const [turning, setTurning] = useState(false);
  const [ready3D, setReady3D] = useState(false);
  const closeZoomRef = useRef<HTMLButtonElement>(null);
  const turn = useRef(0);
  const drag = useRef<{ x: number; start: number } | null>(null);

  // Offered only where it can run well (and never with reduced motion): decided after mount
  useEffect(() => {
    const id = requestAnimationFrame(() => setCan3D(images.length > 0 && canShow3D()));
    return () => cancelAnimationFrame(id);
  }, [images.length]);

  // The zoom view is a modal: Escape closes it and focus moves into it
  useEffect(() => {
    if (!isZoomed) return;
    closeZoomRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsZoomed(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isZoomed]);

  const goToPrevious = () => setCurrentIndex((prev) => (prev === 0 ? images.length - 1 : prev - 1));
  const goToNext = () => setCurrentIndex((prev) => (prev === images.length - 1 ? 0 : prev + 1));

  const stop3D = () => {
    setTurning(false);
    setReady3D(false);
    turn.current = 0;
  };

  return (
    <div className="space-y-5">
      <div className="sf-arch-frame relative mx-auto aspect-[4/5] w-full max-w-[560px] bg-ivory">
        <div className="group sf-arch relative h-full w-full bg-ivory-deep">
          {/* initial={false}: the first image is painted as the server sent it (it is the page's
              largest image); only a change of image fades */}
          <AnimatePresence mode="wait" initial={false}>
            <m.div
              key={currentIndex}
              initial={{ opacity: 0, scale: 1.02 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className={`relative h-full w-full transition-opacity duration-700 ${turning && ready3D ? 'opacity-0' : ''}`}
            >
              <Image
                src={images[currentIndex] || '/placeholder-product.jpg'}
                loader={loaderFor(images[currentIndex])}
                alt={`${productName} - Image ${currentIndex + 1}`}
                fill
                className="object-cover"
                // Full width on phones, about half of the page from the two-column layout up
                sizes="(max-width: 1023px) 92vw, 560px"
                preload={currentIndex === 0}
                fetchPriority={currentIndex === 0 ? 'high' : undefined}
              />
            </m.div>
          </AnimatePresence>

          {turning && (
            <div
              className={`absolute inset-0 cursor-grab touch-none bg-ivory-deep transition-opacity duration-700 active:cursor-grabbing ${ready3D ? 'opacity-100' : 'opacity-0'}`}
              role="img"
              tabIndex={0}
              aria-label={`${productName} in a turning 3D frame. Drag, or use the left and right arrow keys, to turn it.`}
              onPointerDown={(event) => {
                (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
                drag.current = { x: event.clientX, start: turn.current };
              }}
              onPointerMove={(event) => {
                if (!drag.current) return;
                turn.current = drag.current.start + ((event.clientX - drag.current.x) / 180) * Math.PI * 0.5;
              }}
              onPointerUp={() => {
                drag.current = null;
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowLeft') turn.current -= Math.PI / 6;
                if (event.key === 'ArrowRight') turn.current += Math.PI / 6;
              }}
            >
              <SceneBoundary
                onError={() => {
                  setTurning(false);
                  setReady3D(false);
                  setCan3D(false);
                }}
              >
                <ArchScene
                  mode="turn"
                  turn={turn}
                  photos={[images[currentIndex], images[(currentIndex + 1) % images.length]].map((url) => ({ url: textureUrl(url) }))}
                  onReady={() => setReady3D(true)}
                />
              </SceneBoundary>
              {!ready3D && (
                <span className="absolute inset-x-0 bottom-6 text-center font-label text-[0.7rem] uppercase tracking-[0.2em] text-jade-800">
                  Setting the piece…
                </span>
              )}
            </div>
          )}

          {images.length > 1 && !turning && (
            <>
              <button onClick={goToPrevious} className={`${roundButton} absolute left-3 top-1/2 -translate-y-1/2 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100`} aria-label="Previous image">
                <ChevronLeft className="h-5 w-5" {...ICON} />
              </button>
              <button onClick={goToNext} className={`${roundButton} absolute right-3 top-1/2 -translate-y-1/2 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100`} aria-label="Next image">
                <ChevronRight className="h-5 w-5" {...ICON} />
              </button>
            </>
          )}

          {!turning && (
            <button onClick={() => setIsZoomed(true)} className={`${roundButton} absolute bottom-4 right-4`} aria-label="Zoom image">
              <Expand className="h-[18px] w-[18px]" {...ICON} />
            </button>
          )}

          {images.length > 1 && !turning && (
            <div className="absolute bottom-5 left-1/2 -translate-x-1/2 bg-jade-800/85 px-3 py-1 font-label text-xs tracking-[0.14em] text-ivory tabular-nums">
              {currentIndex + 1} / {images.length}
            </div>
          )}
        </div>
      </div>

      {(images.length > 1 || can3D) && (
        <div className="mx-auto flex max-w-[560px] items-end justify-center gap-3">
          {images.length > 1 &&
            images.map((image, index) => (
              <button
                key={`${image}-${index}`}
                onClick={() => {
                  stop3D();
                  setCurrentIndex(index);
                }}
                aria-current={index === currentIndex ? 'true' : undefined}
                className={`relative h-[78px] w-[62px] shrink-0 rounded-t-full border p-[3px] transition-colors ${
                  index === currentIndex && !turning ? 'border-gilt-700' : 'border-rule hover:border-gilt-500'
                }`}
              >
                <span className="sf-arch relative block h-full w-full bg-ivory-deep">
                  <Image
                    src={image || '/placeholder-product.jpg'}
                    loader={loaderFor(image)}
                    alt={`${productName} thumbnail ${index + 1}`}
                    fill
                    sizes="62px"
                    className="object-cover"
                  />
                </span>
              </button>
            ))}
          {can3D && (
            <button
              type="button"
              onClick={() => (turning ? stop3D() : setTurning(true))}
              aria-pressed={turning}
              className="ml-1 flex h-[78px] w-[78px] shrink-0 flex-col items-center justify-center gap-1.5 rounded-t-full border border-gilt-500 bg-jade-800 font-label text-[0.6rem] uppercase tracking-[0.16em] text-gilt-300 transition-colors hover:bg-jade-700"
            >
              {turning ? <Images className="h-5 w-5" {...ICON} /> : <Rotate3d className="h-5 w-5" {...ICON} />}
              {turning ? 'Photos' : 'Turn in 3D'}
            </button>
          )}
        </div>
      )}

      <AnimatePresence>
        {isZoomed && (
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            role="dialog"
            aria-modal="true"
            aria-label={`${productName}, enlarged`}
            className="on-jade fixed inset-0 z-[60] flex items-center justify-center bg-jade-950/95 p-4"
            onClick={() => setIsZoomed(false)}
          >
            <button
              ref={closeZoomRef}
              type="button"
              aria-label="Close enlarged image"
              className="absolute right-4 top-4 z-10 flex h-11 w-11 items-center justify-center rounded-full border border-gilt-500/60 text-gilt-300 hover:bg-gilt-500 hover:text-jade-900"
              onClick={() => setIsZoomed(false)}
            >
              <X className="h-5 w-5" {...ICON} />
            </button>

            <div className="relative h-full max-h-screen w-full max-w-6xl">
              <Image
                src={images[currentIndex] || '/placeholder-product.jpg'}
                loader={loaderFor(images[currentIndex])}
                alt={`${productName} - Zoomed`}
                fill
                sizes="100vw"
                className="object-contain"
                onClick={(e) => e.stopPropagation()}
              />
            </div>

            {images.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous enlarged image"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToPrevious();
                  }}
                  className="absolute left-4 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-gilt-500/60 text-gilt-300 hover:bg-gilt-500 hover:text-jade-900"
                >
                  <ChevronLeft className="h-6 w-6" {...ICON} />
                </button>
                <button
                  type="button"
                  aria-label="Next enlarged image"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToNext();
                  }}
                  className="absolute right-4 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-gilt-500/60 text-gilt-300 hover:bg-gilt-500 hover:text-jade-900"
                >
                  <ChevronRight className="h-6 w-6" {...ICON} />
                </button>
              </>
            )}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
