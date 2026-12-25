import Link from 'next/link';

const SIZES = {
  sm: { name: 'text-[1.6rem]', sub: 'text-[0.55rem] mt-0.5 tracking-[0.5em]' },
  lg: { name: 'text-[2.5rem]', sub: 'text-[0.6875rem] mt-1.5 tracking-[0.5em]' },
} as const;

/**
 * The Vasukriti wordmark: the name in Playfair Display over JEWELS in tracked Cinzel, linking
 * home. `tone="jade"` is for ivory grounds, `tone="ivory"` for emerald ones.
 */
export function Wordmark({ size = 'lg', tone = 'jade' }: { readonly size?: keyof typeof SIZES; readonly tone?: 'jade' | 'ivory' }) {
  const s = SIZES[size];
  return (
    <Link href="/" className="group inline-flex min-h-11 flex-col items-center justify-center text-center leading-none">
      <span className={`font-display font-medium leading-none ${s.name} ${tone === 'jade' ? 'text-jade-800' : 'text-gilt-300'}`}>
        Vasukriti
      </span>{' '}
      <span
        className={`font-label uppercase pl-[0.5em] ${s.sub} ${tone === 'jade' ? 'text-gilt-700' : 'text-gilt-500'}`}
      >
        Jewels
      </span>
    </Link>
  );
}
