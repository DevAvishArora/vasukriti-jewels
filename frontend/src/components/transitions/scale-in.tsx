import { ReactNode } from 'react';

interface ScaleInProps {
  children: ReactNode;
  delay?: number;
  duration?: number;
  className?: string;
}

/** As FadeIn: visible by default, revealed by a scroll-driven CSS animation (globals.css). */
export function ScaleIn({ children, className = '' }: ScaleInProps) {
  return <div className={`sf-reveal ${className}`}>{children}</div>;
}
