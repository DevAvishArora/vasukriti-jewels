'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { loaderFor } from '@/lib/image-loader';
import { ChevronLeft, ChevronRight, Expand, Rotate3d, Images } from 'lucide-react';
import dynamic from 'next/dynamic';
import { canShow3D, textureUrl } from '@/components/emerald/three/texture-url';
import { SceneBoundary } from '@/components/emerald/three/scene-boundary';

// three.js loads only when the shopper asks to turn the piece
const ArchScene = dynamic(() => import('@/components/emerald/three/arch-scene'), { ssr: false });
// The full-screen viewer loads when it is first opened (or when the pointer nears the photo)
const loadViewer = () => import('@/components/client/product/image-viewer');
const ImageViewer = dynamic(() => loadViewer().then((mod) => mod.ImageViewer), { ssr: false });

interface ProductImageGalleryProps {
  readonly images: string[];
  readonly productName: string;
}

const ICON = { strokeWidth: 1.4, 'aria-hidden': true } as const;
const roundButton =
  'flex h-11 w-11 items-center justify-center rounded-full bg-ivory/95 text-jade-800 shadow-[0_8px_20px_-12px_rgb(6_28_21/0.7)] transition-[opacity,background-color] hover:bg-paper';

/**
 * The product's photographs (Emerald Darbar): a tall mehrab arch with a gold hairline, arched
 * thumbnails under it, and, on devices that can draw it, "Turn in 3D" (the same photographs in
 * a gilded 3D arch). The photos sit side by side in a track that a finger swipes through (it
 * snaps to each photo; the arrows and thumbnails move it too). Tapping a photo, or "Zoom image",
 * opens it full screen (image-viewer.tsx) with pinch, double-tap and wheel zoom. The photographs
 * are never altered, so the piece looks as it does in the photo.
 */
export function ProductImageGallery({ images, productName }: ProductImageGalleryProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [can3D, setCan3D] = useState(false);
  const [turning, setTurning] = useState(false);
  const [ready3D, setReady3D] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const turn = useRef(0);
  const drag = useRef<{ x: number; start: number } | null>(null);
  const count = images.length;

  // Offered only where it can run well (and never with reduced motion): decided after mount
  useEffect(() => {
    const id = requestAnimationFrame(() => setCan3D(images.length > 0 && canShow3D()));
    return () => cancelAnimationFrame(id);
  }, [images.length]);

  /** Moves the track to a photo (instantly for a visitor who asks for reduced motion). */
  const show = (index: number) => {
    const next = (index + count) % count;
    setCurrentIndex(next);
    const track = trackRef.current;
    if (!track) return;
    const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    track.scrollTo({ left: next * track.clientWidth, behavior: still ? 'auto' : 'smooth' });
  };

  // A swipe moves the track: the photo it settles on becomes the current one
  const onTrackScroll = () => {
    const track = trackRef.current;
    if (!track || track.clientWidth === 0) return;
    const index = Math.round(track.scrollLeft / track.clientWidth);
    if (index !== currentIndex && index >= 0 && index < count) setCurrentIndex(index);
  };

  const stop3D = () => {
    setTurning(false);
    setReady3D(false);
    turn.current = 0;
  };

  const openViewer = () => {
    if (!turning) setViewerOpen(true);
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="sf-arch-frame relative mx-auto aspect-[4/5] w-full max-w-[560px] bg-ivory">
        <div className="group sf-arch relative h-full w-full bg-ivory-deep" onPointerEnter={() => void loadViewer()}>
          <div
            ref={trackRef}
            onScroll={onTrackScroll}
            // A scrolling region a keyboard can reach: the arrow keys move between photos
            tabIndex={0}
            role="region"
            aria-label={`Photos of ${productName}: use the arrow keys or swipe`}
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight') {
                event.preventDefault();
                show(currentIndex + 1);
              } else if (event.key === 'ArrowLeft') {
                event.preventDefault();
                show(currentIndex - 1);
              } else if (event.key === 'Enter') {
                event.preventDefault();
                openViewer();
              }
            }}
            className={`flex h-full w-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden transition-opacity duration-700 ${turning && ready3D ? 'opacity-0' : ''}`}
            data-testid="gallery-track"
          >
            {images.map((url, index) => (
              <div
                key={`${url}-${index}`}
                className="relative h-full w-full shrink-0 snap-center cursor-zoom-in"
                // Pointer only: keyboard users have the "Zoom image" button
                onClick={openViewer}
                aria-hidden={index !== currentIndex ? true : undefined}
              >
                <Image
                  src={url || '/placeholder-product.jpg'}
                  loader={loaderFor(url)}
                  alt={`${productName} - Image ${index + 1}`}
                  fill
                  className="object-cover"
                  // Full width on phones, about half of the page from the two-column layout up
                  sizes="(max-width: 1023px) 92vw, 560px"
                  preload={index === 0}
                  fetchPriority={index === 0 ? 'high' : undefined}
                  loading={index === 0 ? undefined : 'lazy'}
                  draggable={false}
                />
              </div>
            ))}
          </div>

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
                <span className="absolute inset-x-0 bottom-6 text-center font-label text-xs uppercase tracking-[0.2em] text-jade-800">
                  Setting the piece…
                </span>
              )}
            </div>
          )}

          {count > 1 && !turning && (
            <>
              <button onClick={() => show(currentIndex - 1)} className={`${roundButton} absolute left-3 top-1/2 -translate-y-1/2 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100`} aria-label="Previous image">
                <ChevronLeft className="h-5 w-5" {...ICON} />
              </button>
              <button onClick={() => show(currentIndex + 1)} className={`${roundButton} absolute right-3 top-1/2 -translate-y-1/2 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100`} aria-label="Next image">
                <ChevronRight className="h-5 w-5" {...ICON} />
              </button>
            </>
          )}

          {!turning && (
            <button onClick={openViewer} onFocus={() => void loadViewer()} className={`${roundButton} absolute bottom-4 right-4`} aria-label="Zoom image">
              <Expand className="h-[18px] w-[18px]" {...ICON} />
            </button>
          )}

          {count > 1 && !turning && (
            <div className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 bg-jade-800/85 px-3 py-1 font-label text-xs tracking-[0.14em] text-ivory tabular-nums">
              {currentIndex + 1} / {count}
            </div>
          )}
        </div>
      </div>

      {(count > 1 || can3D) && (
        <div className="mx-auto flex max-w-[560px] items-end justify-center gap-2.5 sm:gap-3">
          {count > 1 &&
            images.map((image, index) => (
              <button
                key={`${image}-${index}`}
                onClick={() => {
                  stop3D();
                  show(index);
                }}
                aria-current={index === currentIndex ? 'true' : undefined}
                className={`relative h-[66px] w-[53px] shrink-0 rounded-t-full border p-[3px] transition-colors sm:h-[78px] sm:w-[62px] ${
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
              className="ml-1 flex h-[66px] w-[66px] shrink-0 flex-col items-center justify-center gap-1 rounded-t-full border border-gilt-500 bg-jade-800 font-label text-xs uppercase tracking-[0.16em] text-gilt-300 transition-colors hover:bg-jade-700 sm:h-[78px] sm:w-[78px] sm:gap-1.5"
            >
              {turning ? <Images className="h-5 w-5" {...ICON} /> : <Rotate3d className="h-5 w-5" {...ICON} />}
              {turning ? 'Photos' : 'Turn in 3D'}
            </button>
          )}
        </div>
      )}

      {viewerOpen && (
        <ImageViewer
          images={images}
          productName={productName}
          startIndex={currentIndex}
          onClose={(index) => {
            setViewerOpen(false);
            show(index);
          }}
        />
      )}
    </div>
  );
}
