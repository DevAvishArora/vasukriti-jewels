'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { loaderFor } from '@/lib/image-loader';
import { m } from 'framer-motion';
import { ChevronRight } from 'lucide-react';
import axiosInstance from '@/lib/axios';
import { categoriesFrom } from '@/lib/storefront-payloads';

interface Category {
  _id: string;
  name: string;
  slug: string;
  image?: {
    url: string;
  };
  isActive: boolean;
}

interface MegaMenuProps {
  onClose: () => void;
  /** The categories the page came with; undefined when the server could not read them (they load here). */
  initialCategories?: Category[];
}

const activeOnly = (list: Category[]) => list.filter((cat) => cat.isActive);

export function MegaMenu({ onClose, initialCategories }: Readonly<MegaMenuProps>) {
  const [categories, setCategories] = useState<Category[]>(() => activeOnly(initialCategories ?? []));
  const [loading, setLoading] = useState(initialCategories === undefined);

  useEffect(() => {
    if (initialCategories !== undefined) return;
    const fetchCategories = async () => {
      try {
        const response = await axiosInstance.get('/categories?stocked=true');
        if (response.data.success) {
          setCategories(activeOnly(categoriesFrom<Category>(response.data)));
        }
      } catch (error) {
        console.error('Failed to fetch categories:', error);
        setCategories([]);
      } finally {
        setLoading(false);
      }
    };
    fetchCategories();
  }, [initialCategories]);

  // Bands for the catalogue as it is priced (about ₹200 to ₹1,500 in Dec 2026). The shop caps its
  // price filter at ₹5,000, so the top band ends there
  const priceRanges = [
    { label: 'Under ₹500', min: 0, max: 500 },
    { label: '₹500 - ₹1,000', min: 500, max: 1000 },
    { label: '₹1,000 - ₹1,500', min: 1000, max: 1500 },
    { label: 'Above ₹1,500', min: 1500, max: 5000 },
  ];

  return (
    <m.div
      className="absolute left-0 right-0 top-full z-40 pt-px"
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8, transition: { duration: 0.15 } }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      onMouseLeave={onClose}
    >
      <div className="sf-panel border-t-0 shadow-[0_30px_60px_-40px_rgb(6_28_21/0.5)]">
        <div className="grid grid-cols-12 gap-12 px-12 py-10">
          <div className="col-span-4">
            <h3 className="sf-eyebrow mb-5 pb-3 border-b border-rule">Shop by category</h3>
            {loading ? (
              <div className="space-y-3">
                {Array.from({ length: 5 }, (_, i) => (
                  <div key={i} className="h-7 sf-skeleton" />
                ))}
              </div>
            ) : (
              <ul className="space-y-0.5">
                {categories.slice(0, 8).map((category) => (
                  <li key={category._id}>
                    <Link
                      href={`/shop?category=${category.slug}`}
                      className="group flex items-center justify-between py-2 font-display text-lg text-jade-800 hover:text-gilt-700 transition-colors"
                      onClick={onClose}
                    >
                      {category.name}
                      <ChevronRight className="h-4 w-4 text-gilt-500 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all" strokeWidth={1.4} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/shop" className="sf-link mt-6" onClick={onClose}>
              View All Products
            </Link>
          </div>

          <div className="col-span-3">
            <h3 className="sf-eyebrow mb-5 pb-3 border-b border-rule">Shop by budget</h3>
            <ul className="space-y-0.5">
              {priceRanges.map((range) => (
                <li key={range.label}>
                  <Link
                    href={`/shop?minPrice=${range.min}&maxPrice=${range.max}`}
                    className="group flex items-center justify-between py-2 font-display text-lg text-jade-800 hover:text-gilt-700 transition-colors"
                    onClick={onClose}
                  >
                    {range.label}
                    <ChevronRight className="h-4 w-4 text-gilt-500 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all" strokeWidth={1.4} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="col-span-5">
            <h3 className="sf-eyebrow mb-5 pb-3 border-b border-rule">Collections</h3>
            <div className="grid grid-cols-4 gap-5">
              {loading
                ? Array.from({ length: 4 }, (_, i) => <div key={i} className="aspect-square rounded-full sf-skeleton" />)
                : categories
                    .filter((category) => category.image?.url)
                    .slice(0, 4)
                    .map((category) => (
                      <Link
                        key={category._id}
                        href={`/shop?category=${category.slug}`}
                        className="sf-medallion-link group block text-center"
                        onClick={onClose}
                        tabIndex={-1}
                        aria-hidden="true"
                      >
                        <div className="sf-medallion aspect-square">
                          <div className="relative">
                            <Image
                              src={category.image!.url}
                              loader={loaderFor(category.image!.url)}
                              alt=""
                              fill
                              sizes="120px"
                              className="object-cover"
                            />
                          </div>
                        </div>
                        <span className="mt-2.5 block font-display text-sm text-jade-800">{category.name}</span>
                      </Link>
                    ))}
            </div>
          </div>
        </div>
      </div>
    </m.div>
  );
}
