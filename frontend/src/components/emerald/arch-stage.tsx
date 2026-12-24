'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import { loaderFor } from '@/lib/image-loader';
import { canShow3D, textureUrl } from './three/texture-url';
import { SceneBoundary } from './three/scene-boundary';

// three.js and react-three-fiber: fetched only when the 3D stage is wanted (see below)
const ArchScene = dynamic(() => import('./three/arch-scene'), { ssr: false });

export interface StagePhoto {
  readonly url: string;
  readonly alt: string;
}

/**
 * Arch boxes of the triptych, as fractions of the stage, measured from the approved board
 * (a 610 x 520 stage: arches of 200 x 330 at (0, 150), 250 x 460 at (180, 60), 200 x 330 at
 * (410, 150)). The centre arch is the tallest and sits in front.
 */
const BOXES = [
  { left: '0%', top: '28.8%', width: '32.8%', height: '63.5%', z: 1, delay: 120 },
  { left: '29.5%', top: '11.5%', width: '41%', height: '88.5%', z: 2, delay: 0 },
  { left: '67.2%', top: '28.8%', width: '32.8%', height: '63.5%', z: 1, delay: 220 },
] as const;

/**
 * The hero's triptych of arched photographs. Everyone gets the photographs, which lean towards
 * the pointer on a desktop (CSS perspective, a few lines of script). On a capable device (see
 * canShow3D) the first sign of attention (moving the pointer over the hero, touching or
 * scrolling the page) loads a WebGL stage that sets the same photos in gilded 3D arches; it fades
 * in over the photographs once drawn and leaves them in place if anything fails. Nothing of it
 * loads with the page, so it costs the first visit nothing.
 */
export function ArchStage({ photos }: { readonly photos: readonly StagePhoto[] }) {
  const stage = useRef<HTMLDivElement>(null);
  const [want3D, setWant3D] = useState(false);
  const [ready3D, setReady3D] = useState(false);
  // Centre arch shows the first photo, the side arches the second and third
  const ordered = [photos[1] ?? photos[0], photos[0], photos[2] ?? photos[0]];

  // Lean towards the pointer (desktop pointers only; reduced motion leaves it still)
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    if (!window.matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) return;
    let frame = 0;
    const onMove = (event: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width - 0.5;
      const y = (event.clientY - rect.top) / rect.height - 0.5;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        el.style.setProperty('--ry', `${(x * 10).toFixed(2)}deg`);
        el.style.setProperty('--rx', `${(-y * 6).toFixed(2)}deg`);
      });
    };
    const onLeave = () => {
      el.style.setProperty('--ry', '0deg');
      el.style.setProperty('--rx', '0deg');
    };
    const host = el.closest('section') ?? el;
    host.addEventListener('pointermove', onMove as EventListener, { passive: true });
    host.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      host.removeEventListener('pointermove', onMove as EventListener);
      host.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  // The 3D stage: only on a capable device, only while the hero is on screen, only after the
  // visitor shows attention, and only once the browser is idle
  useEffect(() => {
    const el = stage.current;
    if (!el || photos.length === 0 || !canShow3D()) return;
    let visible = false;
    let started = false;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    observer.observe(el);
    const start = () => {
      if (started || !visible) return;
      started = true;
      const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
      if (idle) idle(() => setWant3D(true));
      else setTimeout(() => setWant3D(true), 200);
      remove();
    };
    const host = el.closest('section') ?? el;
    const remove = () => {
      host.removeEventListener('pointermove', start);
      window.removeEventListener('touchstart', start);
      window.removeEventListener('scroll', start);
      window.removeEventListener('keydown', start);
    };
    host.addEventListener('pointermove', start, { passive: true });
    window.addEventListener('touchstart', start, { passive: true });
    window.addEventListener('scroll', start, { passive: true });
    window.addEventListener('keydown', start);
    return () => {
      observer.disconnect();
      remove();
    };
  }, [photos.length]);

  return (
    <div
      ref={stage}
      data-stage={ready3D ? '3d' : 'photo'}
      className="relative mx-auto aspect-[610/520] w-full max-w-[340px] [perspective:1400px] sm:max-w-[460px] lg:max-w-[610px]"
    >
      <div
        className={`absolute inset-0 transition-[transform,opacity] duration-[900ms] ease-[cubic-bezier(0.16,1,0.3,1)] [transform-style:preserve-3d] [transform:rotateY(var(--ry,0deg))_rotateX(var(--rx,0deg))] ${
          ready3D ? 'opacity-0' : 'opacity-100'
        }`}
      >
        {BOXES.map((box, i) => {
          const photo = ordered[i];
          return (
            <div
              key={i}
              className="sf-hero-arch absolute"
              style={{ left: box.left, top: box.top, width: box.width, height: box.height, zIndex: box.z, '--d': `${box.delay}ms` } as React.CSSProperties}
            >
              <div className="sf-arch h-full w-full border-[5px] border-jade-800 outline outline-1 outline-gilt-500 lg:border-[6px]">
                <div className="sf-arch relative h-full w-full bg-jade-700">
                  {photo && (
                    <Image
                      src={photo.url}
                      loader={loaderFor(photo.url)}
                      alt={i === 1 ? photo.alt : ''}
                      fill
                      className="object-cover"
                      // The centre arch is the page's largest image: it loads first
                      preload={i === 1}
                      fetchPriority={i === 1 ? 'high' : undefined}
                      sizes={i === 1 ? '(max-width: 1023px) 46vw, 260px' : '(max-width: 1023px) 36vw, 210px'}
                    />
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {want3D && (
        <div className={`absolute -inset-[6%] transition-opacity duration-[900ms] ${ready3D ? 'opacity-100' : 'opacity-0'}`}>
          <SceneBoundary onError={() => setReady3D(false)}>
            <ArchScene
              mode="hero"
              photos={[photos[0], photos[1] ?? photos[0], photos[2] ?? photos[0]].map((p) => ({ url: textureUrl(p.url) }))}
              onReady={() => setReady3D(true)}
            />
          </SceneBoundary>
        </div>
      )}
    </div>
  );
}
