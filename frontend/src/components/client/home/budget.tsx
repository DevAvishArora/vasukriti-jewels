import Link from 'next/link';
import { SectionHeading } from '@/components/emerald/section-heading';

/** Budgets that fit the catalogue as it is priced (₹200 to ₹1,500 in Dec 2026). */
const BUDGETS = [300, 600, 1000, 1500];

/** "Shop by budget": gift-giving starts with a number. Each chip opens the shop up to that price. */
export function Budget() {
  return (
    <section aria-labelledby="budget-heading" className="mx-auto max-w-[1440px] px-4 pt-20 text-center sm:px-6 lg:px-16 lg:pt-24">
      <SectionHeading id="budget-heading" title="Shop by budget" />
      <ul className="mx-auto mt-10 grid max-w-[560px] grid-cols-2 gap-3 sm:flex sm:max-w-none sm:justify-center sm:gap-[18px]">
        {BUDGETS.map((amount) => (
          <li key={amount}>
            <Link
              href={`/shop?minPrice=0&maxPrice=${amount}`}
              className="block border border-gilt-500 bg-paper px-4 py-[18px] font-display text-[1.25rem] text-jade-800 transition-colors duration-300 hover:bg-jade-800 hover:text-ivory sm:px-10 sm:text-[1.375rem]"
            >
              Under ₹{amount.toLocaleString('en-IN')}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
