import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';

interface RatingProps {
  readonly value: number;
  readonly max?: number;
  readonly size?: 'sm' | 'md' | 'lg';
  readonly showValue?: boolean;
}

const SIZE_CLASSES = {
  sm: 'h-3.5 w-3.5',
  md: 'h-4 w-4',
  lg: 'h-5 w-5',
} as const;

/**
 * A star score to read, not to set (the review form has its own star buttons). Screen readers
 * hear one sentence ("Rated 4.5 out of 5") instead of five unlabelled stars.
 */
export function Rating({ value, max = 5, size = 'md', showValue = false }: RatingProps) {
  const score = Math.min(Math.max(Number(value) || 0, 0), max);
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`Rated ${score.toFixed(1)} out of ${max}`}>
      {Array.from({ length: max }, (_, index) => {
        // How much of this star is gold: 1 for a whole star, 0 for none, a part for the last one
        const fill = Math.min(Math.max(score - index, 0), 1);
        return (
          <span key={index} className="relative inline-flex" aria-hidden="true">
            <Star className={cn(SIZE_CLASSES[size], 'text-gilt-300')} strokeWidth={1.5} />
            {fill > 0 && (
              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star className={cn(SIZE_CLASSES[size], 'fill-gilt-500 text-gilt-500')} strokeWidth={1.5} />
              </span>
            )}
          </span>
        );
      })}
      {showValue && <span className="ml-1.5 text-sm text-ink-muted">{score.toFixed(1)}</span>}
    </span>
  );
}
