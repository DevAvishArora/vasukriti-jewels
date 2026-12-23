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
        const response = await axiosInstance.get('/categories');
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
      className="fixed left-0 right-0 top-[57px] z-40"
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.2 }}
      onMouseEnter={(e) => e.stopPropagation()}
      onMouseLeave={onClose}
    >
      <div className="bg-white border-t border-b border-gray-200 shadow-lg">
        <div className="container mx-auto px-8 py-12">
          <div className="grid grid-cols-12 gap-12">
            {/* Shop by Category - 4 columns */}
            <div className="col-span-4">
              <h3 className="text-xs font-light uppercase tracking-wider text-gray-900 mb-6 pb-3 border-b border-gray-100">
                Shop by Category
              </h3>

              {loading ? (
                <div className="space-y-3">
                  {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="h-8 bg-gray-50 animate-pulse" />
                  ))}
                </div>
              ) : (
                <div className="space-y-1">
                  {categories.slice(0, 8).map((category) => (
                    <Link
                      key={category._id}
                      href={`/shop?category=${category.slug}`}
                      className="group flex items-center justify-between py-2 hover:opacity-60 transition-opacity"
                      onClick={onClose}
                    >
                      <span className="text-sm font-light text-gray-900">
                        {category.name}
                      </span>
                      <ChevronRight className="h-3 w-3 text-gray-400 opacity-0 group-hover:opacity-100 group-hover:translate-x-1 transition-all" />
                    </Link>
                  ))}
                </div>
              )}

              <Link
                href="/shop"
                className="inline-flex items-center gap-2 mt-6 pt-4 border-t border-gray-100 text-xs font-light uppercase tracking-wider text-gray-900 hover:opacity-60 transition-opacity"
                onClick={onClose}
              >
                View All Products
                <ChevronRight className="h-3 w-3" />
              </Link>
            </div>

            {/* Shop by Price - 3 columns */}
            <div className="col-span-3">
              <h3 className="text-xs font-light uppercase tracking-wider text-gray-900 mb-6 pb-3 border-b border-gray-100">
                Shop by Price
              </h3>

              <div className="space-y-1">
                {priceRanges.map((range) => (
                  <Link
                    key={range.label}
                    href={`/shop?minPrice=${range.min}&maxPrice=${range.max}`}
                    className="group flex items-center justify-between py-2 hover:opacity-60 transition-opacity"
                    onClick={onClose}
                  >
                    <span className="text-sm font-light text-gray-900">
                      {range.label}
                    </span>
                    <ChevronRight className="h-3 w-3 text-gray-400 opacity-0 group-hover:opacity-100 group-hover:translate-x-1 transition-all" />
                  </Link>
                ))}
              </div>
            </div>

            {/* Featured Images - 5 columns */}
            <div className="col-span-5">
              <h3 className="text-xs font-light uppercase tracking-wider text-gray-900 mb-6 pb-3 border-b border-gray-100">
                Featured Collections
              </h3>

              <div className="grid grid-cols-2 gap-4">
                {loading ? (
                  <>
                    {Array.from({ length: 4 }, (_, i) => (
                      <div key={i} className="aspect-square bg-gray-50 animate-pulse" />
                    ))}
                  </>
                ) : (
                  categories.slice(0, 4).map((category) => (
                    <Link
                      key={category._id}
                      href={`/shop?category=${category.slug}`}
                      className="group relative aspect-square overflow-hidden bg-gray-50"
                      onClick={onClose}
                    >
                      {category.image?.url ? (
                        <Image
                          src={category.image.url}
                          loader={loaderFor(category.image.url)}
                          alt={category.name}
                          fill
                          // Small squares in the desktop menu
                          sizes="200px"
                          className="object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                      ) : (
                        <div className="absolute inset-0 bg-gray-100" />
                      )}

                      {/* Overlay */}
                      <div
                        className="absolute inset-0 opacity-0 group-hover:opacity-90 transition-opacity duration-300"
                        style={{ backgroundColor: '#7e1219' }}
                      />
                    </Link>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </m.div>
  );
}
