'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { loaderFor } from '@/lib/image-loader';
import { SectionHeading } from '@/components/emerald/section-heading';
import axiosInstance from '@/lib/axios-instance';
import { categoriesFrom } from '@/lib/storefront-payloads';

interface Category {
  _id: string;
  name: string;
  slug: string;
  description?: string;
  image?: {
    url: string;
    publicId: string;
  };
  productCount?: number;
}

const withImage = (list: Category[]) => list.filter((cat) => cat.image?.url);

interface CategoryCardsProps {
  /** The categories as the server read them; undefined when it could not, and they load here. */
  readonly initialCategories?: Category[];
}

export function CategoryCards({ initialCategories }: CategoryCardsProps) {
  const [categories, setCategories] = useState<Category[]>(() => withImage(initialCategories ?? []));
  const [loading, setLoading] = useState(initialCategories === undefined);

  useEffect(() => {
    if (initialCategories !== undefined) return;
    const fetchCategories = async () => {
      try {
        const response = await axiosInstance.get('/categories?stocked=true');
        setCategories(withImage(categoriesFrom<Category>(response.data)));
      } catch (error) {
        console.error('Error fetching categories:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchCategories();
  }, [initialCategories]);

  if (!loading && categories.length === 0) return null;

  return (
    <section aria-labelledby="categories-heading" className="pt-20 lg:pt-24">
      <SectionHeading id="categories-heading" title="Shop by category" className="px-4" />
      {/* A row of medallions; it scrolls sideways until they all fit (on a phone, as on the approved
          board, and on a 1024px tablet, where they ran past the edge), centred once they fit */}
      <ul className="sf-reveal-stagger mt-10 flex snap-x snap-mandatory gap-5 overflow-x-auto px-5 pb-2 [scrollbar-width:none] sm:justify-center-safe sm:gap-10 lg:mt-12 lg:gap-14 xl:overflow-visible">
        {loading
          ? Array.from({ length: 5 }, (_, i) => (
              <li key={i} className="w-[92px] shrink-0 sm:w-[150px] lg:w-[170px]">
                <div className="aspect-square rounded-full sf-skeleton" />
                <div className="sf-skeleton mx-auto mt-4 h-4 w-2/3" />
              </li>
            ))
          : categories.map((category, index) => (
              <li key={category._id} className="w-[92px] shrink-0 snap-start sm:w-[150px] lg:w-[170px]" style={{ '--i': index } as React.CSSProperties}>
                <Link href={`/shop?category=${category.slug}`} className="sf-medallion-link block text-center">
                  <div className="sf-medallion aspect-square">
                    <div className="relative bg-ivory-deep">
                      <Image
                        src={category.image!.url}
                        loader={loaderFor(category.image!.url)}
                        alt=""
                        fill
                        sizes="(max-width: 639px) 92px, 170px"
                        className="object-cover"
                      />
                    </div>
                  </div>
                  <span className="mt-3 block font-display text-[1.02rem] text-jade-800 sm:mt-4 sm:text-xl">{category.name}</span>
                </Link>
              </li>
            ))}
      </ul>
    </section>
  );
}
