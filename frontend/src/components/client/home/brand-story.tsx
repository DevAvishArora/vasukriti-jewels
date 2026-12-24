'use client';

import Image from 'next/image';
import { loaderFor } from '@/lib/image-loader';
import Link from 'next/link';
import { Award, Gem, Shield, Star, Heart, Sparkles, Crown, CheckCircle, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import axiosInstance from '@/lib/axios';
import { brandStoryFrom } from '@/lib/storefront-payloads';

// Icon mapping for features
const iconMap: Record<string, LucideIcon> = {
  Gem,
  Shield,
  Award,
  Star,
  Heart,
  Sparkles,
  Crown,
  CheckCircle,
};

const features: NonNullable<BrandStoryData['features']> = [
  { icon: 'Gem', title: 'Handcrafted Excellence', description: 'Every piece meticulously crafted by master artisans' },
  { icon: 'Award', title: 'Heritage Design', description: 'Traditional craftsmanship meets modern elegance' },
];

export interface BrandStoryData {
  image: string;
  heading: string;
  paragraph1: string;
  paragraph2: string;
  features?: Array<{ icon?: string; title: string; description: string }>;
  ctaText?: string;
  ctaLink?: string;
}

interface BrandStoryProps {
  /**
   * The CMS story as the server read it: null when the CMS has none (the built-in story is
   * shown), undefined when the server could not read it (it loads here).
   */
  readonly initialData?: BrandStoryData | null;
}

export function BrandStory({ initialData }: BrandStoryProps) {
  const [data, setData] = useState<BrandStoryData | null>(initialData ?? null);

  useEffect(() => {
    if (initialData !== undefined) return;
    const fetchData = async () => {
      try {
        const response = await axiosInstance.get('/cms/brand-story');
        setData(brandStoryFrom<BrandStoryData>(response.data));
      } catch (error) {
        console.error('Error fetching brand story:', error);
      }
    };
    fetchData();
  }, [initialData]);

  const displayData = data || {
    image: '/images/brand-story.png',
    heading: 'Crafting Timeless Elegance',
    paragraph1: 'Handcrafted jewellery inspired by tradition, designed for today.',
    paragraph2: 'Our master artisans blend traditional Indian jewelry-making techniques with contemporary aesthetics, creating pieces that transcend generations.',
    features: [
      { icon: 'Gem', title: 'Handcrafted Excellence', description: 'Every piece meticulously crafted by master artisans' },
      { icon: 'Award', title: 'Heritage Design', description: 'Traditional craftsmanship meets modern elegance' },
    ],
    ctaText: 'Discover Our Story',
    ctaLink: '/about',
  };

  const displayFeatures = displayData.features || features;

  return (
    <section aria-labelledby="story-heading" className="mx-auto max-w-[1440px] px-5 pt-20 sm:px-6 lg:px-16 lg:pt-28">
      <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-20">
        {/* The story's photograph in a tall mehrab, with a second hairline arch behind it */}
        <div className="relative mx-auto w-full max-w-[440px]">
          <div className="sf-arch-frame sf-reveal-arch relative aspect-[4/5] bg-ivory">
            {/* Emerald behind the photograph, so the frame is never an empty ivory arch while it loads */}
            <div className="sf-arch relative flex h-full items-center justify-center bg-jade-800">
              <span aria-hidden="true" className="block h-3 w-3 rotate-45 bg-gilt-500" />
              {displayData.image && (
                <Image
                  src={displayData.image}
                  loader={loaderFor(displayData.image)}
                  alt=""
                  fill
                  sizes="(max-width: 1023px) 90vw, 440px"
                  className="object-cover"
                />
              )}
            </div>
          </div>
        </div>

        <div className="sf-reveal text-center lg:text-left">
          <h2 id="story-heading" className="sf-title">
            {displayData.heading}
          </h2>
          <div className="mt-5 flex justify-center lg:justify-start">
            <div aria-hidden="true" className="sf-ornament justify-start! before:hidden">
              <i />
            </div>
          </div>
          <div className="mx-auto mt-6 max-w-[56ch] space-y-4 text-[1.02rem] leading-[1.8] text-ink lg:mx-0">
            {displayData.paragraph1 && <p>{displayData.paragraph1}</p>}
            {displayData.paragraph2 && <p className="text-ink-muted">{displayData.paragraph2}</p>}
          </div>

          {displayFeatures.length > 0 && (
            <ul className="mx-auto mt-9 grid max-w-xl gap-6 text-left sm:grid-cols-2 lg:mx-0">
              {displayFeatures.map((feature) => {
                const Icon = (feature.icon && iconMap[feature.icon]) || Gem;
                return (
                  <li key={feature.title} className="flex gap-4">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-gilt-500">
                      <Icon className="h-5 w-5 text-gilt-700" strokeWidth={1.3} aria-hidden="true" />
                    </span>
                    <span>
                      <span className="block font-display text-lg text-jade-800">{feature.title}</span>
                      <span className="mt-1 block text-sm leading-relaxed text-ink-muted">{feature.description}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          <Link href={displayData.ctaLink || '/about'} className="sf-btn sf-btn-line mt-10">
            {displayData.ctaText || 'Discover Our Story'}
          </Link>
        </div>
      </div>
    </section>
  );
}
