'use client';

import Link from 'next/link';
import Image from 'next/image';
import { loaderFor } from '@/lib/image-loader';
import { SectionHeading } from '@/components/emerald/section-heading';
import { WhenNear } from '@/components/emerald/when-near';

export interface OccasionPhoto {
  readonly url: string;
  readonly alt: string;
}

/**
 * Three ways in by occasion. The catalogue has no occasion tags, so each tile opens the shop by
 * price: statement pieces from ₹1,000 for festive wear, pieces up to ₹600 for every day, and
 * gifts up to ₹1,000. The photographs are the shop's own product photos.
 */
const OCCASIONS = [
  { name: 'Festive', line: 'Statement colour for celebrations', href: '/shop?minPrice=1000&sort=-price' },
  { name: 'Everyday', line: 'Light pieces for daily wear', href: '/shop?minPrice=0&maxPrice=600' },
  { name: 'Gifting', line: 'Ready to give, under ₹1,000', href: '/shop?minPrice=0&maxPrice=1000' },
] as const;

export function Occasions({ photos }: { readonly photos: readonly OccasionPhoto[] }) {
  if (photos.length === 0) return null;
  return (
    <section aria-labelledby="occasions-heading" className="mx-auto max-w-[1440px] px-4 pt-20 sm:px-6 lg:px-16 lg:pt-24">
      <SectionHeading id="occasions-heading" title="Shop by occasion" className="lg:sr-only" />
      <ul className="sf-reveal-stagger mt-10 grid gap-4 md:grid-cols-3 lg:mt-0 lg:gap-6">
        {OCCASIONS.map((occasion, index) => {
          const photo = photos[index % photos.length];
          return (
            <li key={occasion.name} style={{ '--i': index } as React.CSSProperties}>
              <Link
                href={occasion.href}
                className="sf-tile sf-framed on-jade group relative block h-[200px] overflow-hidden bg-jade-800 sm:h-[300px] lg:h-[460px]"
                style={{ '--frame-inset': '14px' } as React.CSSProperties}
              >
                <WhenNear>
                  <Image
                    src={photo.url}
                    loader={loaderFor(photo.url)}
                    alt=""
                    fill
                    sizes="(max-width: 767px) 94vw, 32vw"
                    // Already gated by WhenNear: load at once when rendered
                    loading="eager"
                    className="object-cover"
                  />
                </WhenNear>
                <span aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(180deg,rgb(9_42_32/0)_38%,rgb(9_42_32/0.92))]" />
                <span className="absolute bottom-7 left-7 right-7 z-[2] text-ivory lg:bottom-9 lg:left-9">
                  <span className="block font-display text-[1.9rem] leading-tight lg:mt-2 lg:text-4xl">{occasion.name}</span>
                  <span className="mt-1 block text-[0.94rem] text-jade-200">{occasion.line}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
