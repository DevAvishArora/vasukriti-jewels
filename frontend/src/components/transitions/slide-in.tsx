import { ReactNode } from 'react';

interface SlideInProps {
  children: ReactNode;
  delay?: number;
  duration?: number;
  className?: string;
  from?: 'left' | 'right' | 'top' | 'bottom';
}

/** As FadeIn: visible by default, revealed by a scroll-driven CSS animation (globals.css). */
export function SlideIn({ children, className = '' }: SlideInProps) {
  return <div className={`sf-reveal ${className}`}>{children}</div>;
}
