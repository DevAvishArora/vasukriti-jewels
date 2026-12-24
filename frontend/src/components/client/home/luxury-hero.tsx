'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import axiosInstance from '@/lib/axios-instance';
import { heroesFrom } from '@/lib/storefront-payloads';
import { ArchStage, type StagePhoto } from '@/components/emerald/arch-stage';

interface HeroImage {
  url: string;
  publicId: string;
  alt: string;
}

interface HeroCTA {
  text: string;
  link: string;
  style: string;
}

interface HeroDesign {
  layout: string;
  overlay: {
    enabled: boolean;
    color: string;
  };
  textAlignment: string;
  animation: string;
  height: string;
}

export interface HeroSection {
  _id: string;
  title: string;
  subtitle: string;
  description: string;
  images: HeroImage[];
  cta: HeroCTA;
  secondaryCta: HeroCTA;
  design: HeroDesign;
  isActive: boolean;
  order: number;
}

interface LuxuryHeroProps {
  /** The slides as the server read them; undefined when it could not, and they load here. */
  readonly initialHeroes?: HeroSection[];
  /** Product photographs that fill the arches a slide has no image for. */
  readonly fallbackPhotos?: StagePhoto[];
}

/** Shown when the CMS has no active hero: the approved Emerald Darbar line. */
const BUILT_IN = {
  subtitle: 'The enamel collection',
  title: 'Heirloom colour, everyday ease.',
  description: 'Handcrafted enamel bangles and gold-tone earrings, chosen for colour and priced for every day.',
  cta: { text: 'Shop the collection', link: '/shop' },
  secondaryCta: { text: 'Gifts under ₹1,000', link: '/shop?minPrice=0&maxPrice=1000' },
};

/**
 * The title split at its first comma (or line break): the first clause in roman, the rest in
 * gold italic, as "Heirloom colour, / everyday ease." A title with neither stays on one voice.
 */
export function splitTitle(title: string): [string, string] {
  const text = title.trim();
  const newline = text.indexOf('\n');
  if (newline > 0) return [text.slice(0, newline).trim(), text.slice(newline + 1).trim()];
  const comma = text.indexOf(',');
  if (comma > 0 && comma < text.length - 1) return [text.slice(0, comma + 1), text.slice(comma + 1).trim()];
  return [text, ''];
}

/**
 * The home hero (Emerald Darbar): an emerald panel inside a gold hairline frame; the CMS title,
 * description and buttons on the left, and a triptych of arched photographs on the right that
 * leans towards the pointer (and turns in 3D on capable devices, arch-stage.tsx). On a phone
 * the arches come first and the copy is centred under them.
 */
export function LuxuryHero({ initialHeroes, fallbackPhotos = [] }: LuxuryHeroProps) {
  const [heroes, setHeroes] = useState<HeroSection[]>(() => initialHeroes ?? []);
  const [currentSlide, setCurrentSlide] = useState(0);
  const [loading, setLoading] = useState(initialHeroes === undefined);

  useEffect(() => {
    if (initialHeroes !== undefined) return;
    const fetchHeroes = async () => {
      try {
        const response = await axiosInstance.get('/cms/hero/active');
        setHeroes(heroesFrom<HeroSection>(response.data));
      } catch (error) {
        console.error('Error fetching hero sections:', error);
        setHeroes([]);
      } finally {
        setLoading(false);
      }
    };
    fetchHeroes();
  }, [initialHeroes]);

  const hero = heroes[currentSlide];
  const subtitle = hero ? hero.subtitle : BUILT_IN.subtitle;
  const [lead, tail] = splitTitle(hero ? hero.title : BUILT_IN.title);
  const description = hero ? hero.description : BUILT_IN.description;
  const primary = hero ? (hero.cta?.text ? hero.cta : null) : BUILT_IN.cta;
  const secondary = hero ? (hero.secondaryCta?.text ? hero.secondaryCta : BUILT_IN.secondaryCta) : BUILT_IN.secondaryCta;

  const photos: StagePhoto[] = [
    ...(hero?.images ?? []).filter((image) => image?.url).map((image) => ({ url: image.url, alt: image.alt || hero.title })),
    ...fallbackPhotos,
  ].slice(0, 3);

  return (
    <section
      aria-roledescription={heroes.length > 1 ? 'carousel' : undefined}
      aria-label={heroes.length > 1 ? 'Featured collections' : undefined}
      className="on-jade sf-jade sf-framed relative mx-2.5 mt-2.5 overflow-hidden lg:mx-16 lg:mt-7"
    >
      <div className="relative mx-auto grid max-w-[1312px] items-center gap-2 px-5 pb-12 pt-8 lg:min-h-[clamp(560px,44vw,660px)] lg:grid-cols-2 lg:gap-0 lg:px-0 lg:py-0">
        {/* Copy: second on a phone, first on a desktop */}
        <div key={`copy-${currentSlide}`} className="sf-hero-copy order-2 text-center lg:order-1 lg:pl-[clamp(48px,6.25vw,90px)] lg:pr-6 lg:text-left">
          {subtitle && (
            <p className="sf-eyebrow" style={{ '--i': 0 } as React.CSSProperties}>
              {subtitle}
            </p>
          )}
          <h1
            className="mt-4 font-display font-normal leading-[1.05] tracking-[-0.015em] text-ivory text-[clamp(2.4rem,1.6rem+3.6vw,4.375rem)] lg:mt-5"
            style={{ '--i': 1 } as React.CSSProperties}
          >
            {loading && !hero ? (
              <span className="inline-block h-[1em] w-[8ch] bg-jade-700" aria-hidden="true" />
            ) : (
              <>
                <span className={tail ? 'block' : undefined}>{tail ? `${lead} ` : lead}</span>
                {tail && <em className="block italic text-gilt-300">{tail}</em>}
              </>
            )}
          </h1>
          {description && (
            <p
              className="mx-auto mt-5 max-w-[440px] text-[0.98rem] leading-[1.7] text-jade-200 lg:mx-0 lg:mt-6 lg:text-[1.0625rem]"
              style={{ '--i': 2 } as React.CSSProperties}
            >
              {description}
            </p>
          )}
          <div
            className="mt-7 flex flex-col gap-3 sm:flex-row sm:justify-center lg:mt-9 lg:justify-start lg:gap-4"
            style={{ '--i': 3 } as React.CSSProperties}
          >
            {primary && (
              <Link href={primary.link || '/shop'} className="sf-btn sf-btn-gilt w-full sm:w-auto">
                {primary.text}
              </Link>
            )}
            {secondary && (
              <Link href={secondary.link || '/shop'} className="sf-btn sf-btn-line-gilt hidden sm:inline-flex">
                {secondary.text}
              </Link>
            )}
          </div>

          {heroes.length > 1 && (
            <div className="mt-8 flex justify-center gap-3 lg:justify-start" role="group" aria-label="Choose a slide">
              {heroes.map((h, index) => (
                <button
                  key={h._id}
                  onClick={() => setCurrentSlide(index)}
                  className="group flex h-11 w-11 items-center justify-center"
                  aria-label={`Go to slide ${index + 1}`}
                  aria-current={index === currentSlide ? 'true' : undefined}
                >
                  <span
                    className={`block h-2 w-2 rotate-45 border border-gilt-500 transition-colors ${
                      index === currentSlide ? 'bg-gilt-500' : 'bg-transparent group-hover:bg-gilt-500/50'
                    }`}
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* The arches */}
        <div className="order-1 lg:order-2 lg:h-full lg:flex lg:items-center lg:pr-[clamp(24px,3vw,56px)]">
          <ArchStage key={`stage-${currentSlide}`} photos={photos} />
        </div>
      </div>
    </section>
  );
}
