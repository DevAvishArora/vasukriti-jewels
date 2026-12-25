'use client';

import { useState, useEffect, useId } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { ChevronDown, ChevronUp } from 'lucide-react';
import axiosInstance from '@/lib/axios-instance';
import { categoriesFrom } from '@/lib/storefront-payloads';
import type { Category } from '@/types';

interface FilterState {
  categories: string[];
  minPrice: number;
  maxPrice: number;
}

interface ProductFiltersProps {
  readonly filters: FilterState;
  readonly onFilterChange: (filters: FilterState) => void;
  readonly onClearFilters: () => void;
  readonly maxPrice: number;
  /** The categories the page came with; undefined when the server could not read them (they load here). */
  readonly categories?: Category[];
}

export function ProductFilters({ filters, onFilterChange, onClearFilters, maxPrice, categories: initialCategories }: ProductFiltersProps) {
  // The filters are rendered twice on a phone (hidden sidebar and sheet): ids must not collide
  const idPrefix = useId();
  const [categories, setCategories] = useState<Category[]>(() => initialCategories ?? []);
  const [expandedSections, setExpandedSections] = useState({
    category: true,
    price: true,
  });

  useEffect(() => {
    if (initialCategories !== undefined) return;
    const fetchCategories = async () => {
      try {
        const response = await axiosInstance.get('/categories?stocked=true');
        setCategories(categoriesFrom<Category>(response.data));
      } catch (error) {
        console.error('Error fetching categories:', error);
        setCategories([]); // Ensure it's always an array
      }
    };

    fetchCategories();
  }, [initialCategories]);

  const toggleSection = (section: keyof typeof expandedSections) => {
    setExpandedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  const handleCategoryChange = (categoryId: string, checked: boolean) => {
    const newCategories = checked
      ? [...filters.categories, categoryId]
      : filters.categories.filter((id) => id !== categoryId);

    onFilterChange({ ...filters, categories: newCategories });
  };

  const handlePriceChange = (values: number[]) => {
    onFilterChange({
      ...filters,
      minPrice: values[0],
      maxPrice: values[1],
    });
  };

  const hasActiveFilters =
    filters.categories.length > 0 ||
    filters.minPrice > 0 ||
    filters.maxPrice < maxPrice;

  const sectionToggle = 'flex min-h-11 w-full items-center justify-between py-1 text-left';
  return (
    <div>
      <div className="flex items-center justify-between border-b border-rule pb-4">
        <h2 className="font-display text-2xl text-jade-800">Filters</h2>
        {hasActiveFilters && (
          <button type="button" onClick={onClearFilters} className="sf-link">
            Clear
          </button>
        )}
      </div>

      <div className="border-b border-rule py-6">
        <button type="button" onClick={() => toggleSection('category')} className={sectionToggle} aria-expanded={expandedSections.category}>
          <h3 className="sf-eyebrow">Category</h3>
          {expandedSections.category ? (
            <ChevronUp className="h-4 w-4 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
          )}
        </button>

        {expandedSections.category && (
          <div className="mt-4 space-y-1">
            {Array.isArray(categories) && categories.length > 0 ? (
              categories.map((category) => (
                <div key={category._id} className="flex items-center gap-3">
                  <Checkbox
                    id={`${idPrefix}-category-${category._id}`}
                    checked={filters.categories.includes(category._id)}
                    onCheckedChange={(checked) => handleCategoryChange(category._id, checked as boolean)}
                    className="h-[18px] w-[18px] rounded-none border-jade-800/50 bg-paper focus-visible:ring-jade-800 data-[state=checked]:border-jade-800 data-[state=checked]:bg-jade-800 data-[state=checked]:text-gilt-300"
                  />
                  <Label htmlFor={`${idPrefix}-category-${category._id}`} className="flex min-h-11 flex-1 cursor-pointer items-center text-[0.95rem] font-normal text-ink">
                    {category.name}
                  </Label>
                </div>
              ))
            ) : (
              <div className="space-y-2" aria-label="Loading categories">
                {Array.from({ length: 5 }, (_, i) => (
                  <div key={i} className="sf-skeleton h-6 w-3/4" />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="border-b border-rule py-6">
        <button type="button" onClick={() => toggleSection('price')} className={sectionToggle} aria-expanded={expandedSections.price}>
          <h3 className="sf-eyebrow">Price</h3>
          {expandedSections.price ? (
            <ChevronUp className="h-4 w-4 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
          )}
        </button>

        {expandedSections.price && (
          <div className="mt-6 space-y-4 px-1">
            <Slider
              value={[filters.minPrice, filters.maxPrice]}
              onValueChange={handlePriceChange}
              min={0}
              max={maxPrice}
              step={100}
              aria-label="Price range"
              className="w-full"
            />
            <div className="flex items-center justify-between text-sm text-ink-muted tabular-nums">
              <span>₹{filters.minPrice.toLocaleString('en-IN')}</span>
              <span>₹{filters.maxPrice.toLocaleString('en-IN')}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
