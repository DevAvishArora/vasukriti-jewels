'use client';

import { usePathname } from 'next/navigation';
import { useState } from 'react';

/**
 * Pages arrive with a short settle (a rise and a clearing blur, globals.css .sf-page-enter)
 * when the shopper moves between them. The first page of a visit is painted as the server sent
 * it, with no animation, so nothing delays its first paint; reduced motion turns it off.
 */
export function PageTransition({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const [firstPath] = useState(pathname);
  const animate = pathname !== firstPath;
  return (
    <div key={pathname} className={animate ? 'sf-page-enter' : undefined}>
      {children}
    </div>
  );
}
