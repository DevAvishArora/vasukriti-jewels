'use client';

import { domAnimation, LazyMotion } from 'framer-motion';

/**
 * Every animated element is an `m.*` component with the `domAnimation` features (animate, exit,
 * hover, tap, in-view): about half the code of the full `motion.*`, which also carries drag and
 * layout animation. Only the cart's item lists animate layout; they wrap themselves in a
 * LazyMotion with domMax, so that code loads with the cart alone. `strict` turns a stray `motion.*`, which would
 * bring the whole library back, into an error. The features load with the page (not later), so
 * every animation starts when it always did.
 */
export function MotionProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <LazyMotion features={domAnimation} strict>
      {children}
    </LazyMotion>
  );
}
