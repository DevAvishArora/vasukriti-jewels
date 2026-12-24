'use client';

import { useRef } from 'react';
import { Star, ChevronLeft, ChevronRight } from 'lucide-react';
import { SectionHeading } from '@/components/emerald/section-heading';

const testimonials = [
  {
    id: 1,
    name: 'Priya Sharma',
    location: 'Mumbai',
    rating: 5,
    text: 'Absolutely stunning jewelry! The quality is exceptional and the designs are so unique. I get compliments every time I wear my necklace. The craftsmanship is impeccable and truly reflects Indian heritage.',
    initials: 'PS',
    featured: true,
  },
  {
    id: 2,
    name: 'Rajesh Kumar',
    location: 'Delhi',
    rating: 5,
    text: 'Bought an engagement ring here and my fiancée loved it! The customer service was excellent and the prices are very reasonable.',
    initials: 'RK',
  },
  {
    id: 3,
    name: 'Anita Desai',
    location: 'Bangalore',
    rating: 5,
    text: 'Beautiful collection and authentic products. Fast delivery and secure packaging. Highly recommend Vasukriti!',
    initials: 'AD',
  },
  {
    id: 4,
    name: 'Vikram Singh',
    location: 'Jaipur',
    rating: 5,
    text: 'The traditional designs with a modern touch are exactly what I was looking for. Quality and authenticity guaranteed.',
    initials: 'VS',
  },
];

/**
 * Real customer words (confirmed by the owner), in an emerald room. A row of framed quotes that
 * scrolls sideways (snapping card by card); arrows move it on a desktop.
 */
export function Testimonials() {
  const track = useRef<HTMLUListElement>(null);

  const scrollBy = (direction: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    const card = el.querySelector('li');
    const step = card ? card.getBoundingClientRect().width + 28 : el.clientWidth;
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  return (
    <section aria-labelledby="testimonials-heading" className="on-jade sf-jade mt-20 py-20 lg:mt-24 lg:py-[90px]">
      <div className="mx-auto max-w-[1440px] px-5 sm:px-6 lg:px-16">
        <SectionHeading id="testimonials-heading" title="Words we treasure" />

        <ul
          ref={track}
          className="sf-reveal mt-12 flex snap-x snap-mandatory gap-5 overflow-x-auto pb-4 [scrollbar-color:var(--color-gilt-500)_transparent] lg:gap-7"
          tabIndex={0}
          aria-label="Customer testimonials"
        >
          {testimonials.map((testimonial) => (
            <li key={testimonial.id} className="w-[86%] shrink-0 snap-start sm:w-[calc(50%-10px)] lg:w-[calc((100%-56px)/3)]">
              <figure className="flex h-full flex-col border border-gilt-500/50 px-7 py-9 text-center lg:px-8 lg:py-10">
                <div className="flex justify-center gap-1 text-gilt-500" aria-label={`Rated ${testimonial.rating} out of 5`} role="img">
                  {Array.from({ length: testimonial.rating }, (_, i) => (
                    <Star key={i} className="h-4 w-4 fill-current" strokeWidth={0} aria-hidden="true" />
                  ))}
                </div>
                <blockquote className="mt-5 flex-1 font-display text-[1.15rem] italic leading-[1.55] text-ivory lg:text-[1.3rem]">
                  <p>&ldquo;{testimonial.text}&rdquo;</p>
                </blockquote>
                <figcaption className="mt-6 font-label text-[0.6875rem] uppercase tracking-[0.22em] text-gilt-300">
                  {testimonial.name} · {testimonial.location}
                </figcaption>
              </figure>
            </li>
          ))}
        </ul>

        <div className="mt-6 hidden justify-center gap-3 lg:flex">
          <button type="button" onClick={() => scrollBy(-1)} className="flex h-11 w-11 items-center justify-center rounded-full border border-gilt-500/70 text-gilt-300 transition-colors hover:bg-gilt-500 hover:text-jade-900" aria-label="Previous testimonial">
            <ChevronLeft className="h-5 w-5" strokeWidth={1.4} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => scrollBy(1)} className="flex h-11 w-11 items-center justify-center rounded-full border border-gilt-500/70 text-gilt-300 transition-colors hover:bg-gilt-500 hover:text-jade-900" aria-label="Next testimonial">
            <ChevronRight className="h-5 w-5" strokeWidth={1.4} aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
