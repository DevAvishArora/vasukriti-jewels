import { ReactNode } from 'react';

interface FadeInProps {
  children: ReactNode;
  /** Kept for callers; the reveal is driven by the scroll position (globals.css .sf-reveal). */
  delay?: number;
  duration?: number;
  className?: string;
  direction?: 'up' | 'down' | 'left' | 'right' | 'none';
}

/**
 * Content that rises into place as it scrolls into view. It is visible by default (no script,
 * no hidden first frame): the motion is a scroll-driven CSS animation where the browser has it,
 * and none with reduced motion.
 */
export function FadeIn({ children, className = '' }: FadeInProps) {
  return <div className={`sf-reveal ${className}`}>{children}</div>;
}
