'use client';

import { Shield, Truck, Award, RefreshCw, Heart, Sparkles, Star, CheckCircle, Gift, Gem, Tag, Hammer, Banknote, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import axiosInstance from '@/lib/axios';
import { whyChooseUsFrom } from '@/lib/storefront-payloads';

const iconMap: Record<string, LucideIcon> = {
  shield: Shield,
  truck: Truck,
  award: Award,
  refresh: RefreshCw,
  heart: Heart,
  sparkles: Sparkles,
  certificate: Award,
  hammer: Hammer,
  tag: Tag,
  cash: Banknote,
  star: Star,
  check: CheckCircle,
  gift: Gift,
  diamond: Gem,
};

export interface WhyChooseUsFeature {
  _id: string;
  title: string;
  description: string;
  icon: string;
  order: number;
}

/** Always shown first: prices include GST (owner decision, 23 Dec 2026). */
const GST_ITEM: WhyChooseUsFeature = {
  _id: 'gst',
  title: 'Prices include GST',
  description: 'What you see is what you pay',
  icon: 'tag',
  order: 0,
};

/** Second when admin Settings offer cash on delivery (owner decision, 23 Dec 2026). */
const COD_ITEM: WhyChooseUsFeature = {
  _id: 'cod',
  title: 'Cash on Delivery',
  description: 'Pay when your order arrives',
  icon: 'cash',
  order: 0,
};

/** Shown when the CMS has no features. */
const DEFAULT_FEATURES: WhyChooseUsFeature[] = [
  { _id: '3', title: 'Lifetime Warranty', description: 'Manufacturing defects covered', icon: 'award', order: 3 },
];

interface WhyChooseUsProps {
  /**
   * The CMS features as the server read them: null when the CMS has none, undefined when the
   * server could not read them (they load here).
   */
  readonly initialFeatures?: WhyChooseUsFeature[] | null;
  /** Whether cash on delivery is offered (admin Settings); undefined when not known. */
  readonly codOffered?: boolean;
}

export function WhyChooseUs({ initialFeatures, codOffered }: WhyChooseUsProps) {
  const [features, setFeatures] = useState<WhyChooseUsFeature[]>(() => initialFeatures ?? DEFAULT_FEATURES);
  const [loading, setLoading] = useState(initialFeatures === undefined);

  useEffect(() => {
    if (initialFeatures !== undefined) return;
    const fetchFeatures = async () => {
      try {
        const response = await axiosInstance.get('/why-choose-us');
        const loaded = whyChooseUsFrom<WhyChooseUsFeature>(response.data);
        if (loaded) setFeatures(loaded);
      } catch (error) {
        console.error('Error fetching why-choose-us features:', error);
      } finally {
        setLoading(false);
      }
    };
    fetchFeatures();
  }, [initialFeatures]);

  // Prices include GST (owner decision, PRODUCT.md) always first, cash on delivery next when it is
  // offered, then every CMS feature
  const fixed = codOffered ? [GST_ITEM, COD_ITEM] : [GST_ITEM];
  const taken = new Set(fixed.map((f) => f.title.toLowerCase()));
  const items = [...fixed, ...features.filter((f) => !taken.has(f.title.trim().toLowerCase()))];

  return (
    <section aria-labelledby="promises-heading" className="mt-20 border-y border-rule lg:mt-24">
      <h2 id="promises-heading" className="sr-only">
        Shopping with Vasukriti
      </h2>
      <ul className="mx-auto grid max-w-[1440px] grid-cols-1 px-5 sm:grid-cols-2 sm:gap-y-10 sm:px-6 sm:py-14 lg:grid-cols-[repeat(auto-fit,minmax(200px,1fr))] lg:px-16 lg:py-[60px]">
        {loading && features === DEFAULT_FEATURES
          ? Array.from({ length: 4 }, (_, i) => (
              <li key={i} className="flex items-center gap-4 border-b border-rule py-4 sm:block sm:border-0 sm:py-0 sm:text-center">
                <div className="sf-skeleton mx-auto h-8 w-8" />
                <div className="sf-skeleton mx-auto mt-3 h-4 w-1/2" />
              </li>
            ))
          : items.map((feature) => {
              const Icon = iconMap[feature.icon] || Award;
              return (
                <li
                  key={feature._id}
                  className="flex items-center gap-4 border-b border-rule py-4 last:border-b-0 sm:flex-col sm:gap-0 sm:border-0 sm:py-0 sm:text-center"
                >
                  <Icon className="h-7 w-7 shrink-0 text-gilt-700 sm:h-[34px] sm:w-[34px]" strokeWidth={1.2} aria-hidden="true" />
                  <div>
                    <h3 className="font-display text-[1.1rem] text-jade-800 sm:mt-3 sm:text-[1.1875rem]">{feature.title}</h3>
                    <p className="mt-0.5 hidden text-[0.8125rem] text-ink-muted sm:mt-1.5 sm:block">{feature.description}</p>
                  </div>
                </li>
              );
            })}
      </ul>
    </section>
  );
}
