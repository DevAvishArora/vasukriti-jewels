import { Children, isValidElement, cloneElement, ReactNode, ReactElement } from 'react';

interface StaggerContainerProps {
  children: ReactNode;
  className?: string;
  staggerDelay?: number;
}

/** framer-motion variants some callers still import; the components below no longer use them. */
export const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0 },
};

/**
 * A list whose items rise in turn as it scrolls into view (globals.css .sf-reveal-stagger, each
 * item's --i sets its turn). Visible by default; items added later (data that arrives after the
 * page) simply appear, they are never left hidden.
 */
export function StaggerContainer({ children, className = '' }: StaggerContainerProps) {
  let index = 0;
  const items = Children.map(children, (child) => {
    if (!isValidElement(child)) return child;
    const element = child as ReactElement<{ style?: React.CSSProperties }>;
    const i = index++;
    return cloneElement(element, { style: { ...element.props.style, '--i': i } as React.CSSProperties });
  });
  return <div className={`sf-reveal-stagger ${className}`}>{items}</div>;
}

export function StaggerItem({ children, className = '', style }: { children: ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={className} style={style}>
      {children}
    </div>
  );
}
