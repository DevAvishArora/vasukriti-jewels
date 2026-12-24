'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Renders its children once the placeholder comes within `margin` of the screen. For large
 * below-the-fold photographs: the browser's own lazy loading starts far earlier (over a thousand
 * pixels ahead), so on a phone they would still compete with the first screen's image.
 */
export function WhenNear({ children, margin = '400px' }: { readonly children: React.ReactNode; readonly margin?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: margin }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [near, margin]);
  return near ? <>{children}</> : <span ref={ref} aria-hidden="true" className="absolute inset-0" />;
}
