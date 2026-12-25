'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { Search, X, TrendingUp } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { loaderFor } from '@/lib/image-loader';
import axiosInstance from '@/lib/axios';
import { finalPriceOf } from '@/lib/pricing';
import { returnFocusTarget, searchDraft } from '@/components/client/layout/overlay-shells';
import { BACKDROP_MOTION } from '@/components/client/layout/overlay-motion';
import { useContinueEntry } from '@/components/client/layout/lazy-overlay';

interface SearchProduct {
  _id: string;
  name: string;
  slug: string;
  images: Array<{ url: string }>;
  price: number;
  discount?: number;
  // null when the product's category was deleted or never linked
  category: {
    name: string;
    slug: string;
  } | null;
}

interface SearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A shell of the dialog stood in for this opening: carry on its zoom-in (see lazy-overlay). */
  fromShell?: boolean;
}

export function SearchDialog({ open, onOpenChange, fromShell = false }: SearchDialogProps) {
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const panelRef = useContinueEntry(fromShell);
  // Starts from whatever was typed into the shell that stood in while this code loaded
  const [query, setQuery] = useState(() => searchDraft.value);
  useEffect(() => {
    searchDraft.value = '';
  }, []);
  const [products, setProducts] = useState<SearchProduct[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  // The query the shown results answer: "no pieces found" waits until a search has finished
  const [answered, setAnswered] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  // Load recent searches from localStorage
  useEffect(() => {
    // A damaged value (edited by hand, an old format) is ignored rather than breaking the dialog
    try {
      const saved: unknown = JSON.parse(localStorage.getItem('recentSearches') ?? '[]');
      if (Array.isArray(saved)) setRecentSearches(saved.filter((term): term is string => typeof term === 'string'));
    } catch {
      localStorage.removeItem('recentSearches');
    }
  }, []);

  // Focus input when dialog opens
  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [open]);

  // Debounced search
  useEffect(() => {
    if (!query.trim()) {
      setProducts([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsLoading(true);
      try {
        const response = await axiosInstance.get('/products', {
          params: {
            search: query,
            limit: 8,
          },
        });

        if (response.data.success) {
          setProducts(response.data.data.products || []);
        }
      } catch (error) {
        console.error('Search error:', error);
        setProducts([]);
      } finally {
        setIsLoading(false);
        setAnswered(query);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query]);

  const saveSearch = (searchTerm: string) => {
    const updated = [searchTerm, ...recentSearches.filter(s => s !== searchTerm)].slice(0, 5);
    setRecentSearches(updated);
    localStorage.setItem('recentSearches', JSON.stringify(updated));
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      saveSearch(query.trim());
      router.push(`/search?q=${encodeURIComponent(query.trim())}`);
      onOpenChange(false);
    }
  };

  const handleProductClick = () => {
    if (query.trim()) {
      saveSearch(query.trim());
    }
    onOpenChange(false);
  };

  // Words from the catalogue's own vocabulary (enamel bangles and earrings, Dec 2026)
  const popularSearches = ['Enamel', 'Bangle', 'Earring', 'Studs', 'Hoop'];
  const chip = 'px-4 py-2 border border-rule bg-paper text-sm text-jade-800 hover:border-gilt-500 transition-colors';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={panelRef}
        className="sf top-[8vh] translate-y-0 max-w-[calc(100%-1.5rem)] gap-0 rounded-none border border-gilt-500 bg-ivory p-0 sm:max-w-2xl motion-reduce:animate-none!"
        overlayClassName={BACKDROP_MOTION}
        showCloseButton={false}
        // Opened from state, not a Radix trigger: remember what had focus and give it back on close
        onOpenAutoFocus={(event) => {
          returnFocusRef.current = returnFocusTarget(document.activeElement);
          // Focus the field with the caret at the end: the dialog's own autofocus selects its text,
          // so what was typed into the shell would be replaced by the next key
          event.preventDefault();
          const input = inputRef.current;
          input?.focus();
          input?.setSelectionRange(input.value.length, input.value.length);
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current?.focus();
        }}
      >
        <DialogTitle className="sr-only">Search the shop</DialogTitle>
        <form onSubmit={handleSearchSubmit} className="relative border-b border-rule" role="search">
          <Search className="absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-gilt-700" strokeWidth={1.4} aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search for jewelry..."
            aria-label="Search for jewellery"
            className="w-full bg-transparent py-5 pl-14 pr-14 font-display text-xl text-jade-800 placeholder:font-body placeholder:text-base focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-jade-800"
            >
              <X className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
            </button>
          )}
        </form>

        <div className="max-h-[60vh] overflow-y-auto" aria-live="polite">
          {isLoading && (
            <div className="space-y-2 p-4" aria-label="Searching">
              {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="sf-skeleton h-[72px]" />
              ))}
            </div>
          )}

          {!isLoading && query && products.length > 0 && (
            <div className="p-4">
              <p className="sf-eyebrow mb-3 px-1">Pieces ({products.length})</p>
              <ul className="space-y-1.5">
                {products.map((product) => (
                  <li key={product._id}>
                    <Link
                      href={`/products/${product.slug}`}
                      onClick={handleProductClick}
                      className="flex items-center gap-4 border border-transparent bg-paper p-2.5 transition-colors hover:border-gilt-500"
                    >
                      <span className="relative h-16 w-[52px] shrink-0 overflow-hidden rounded-t-full bg-ivory-deep">
                        {product.images?.[0]?.url && (
                          <Image src={product.images[0].url} loader={loaderFor(product.images[0].url)} alt="" fill sizes="52px" className="object-cover" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-display text-[1.05rem] text-jade-800">{product.name}</span>
                        {product.category?.name && <span className="mt-0.5 block text-xs text-ink-muted">{product.category.name}</span>}
                      </span>
                      <span className="sf-price text-sm">₹{finalPriceOf(product).toLocaleString('en-IN')}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Link
                href={`/search?q=${encodeURIComponent(query)}`}
                onClick={() => {
                  saveSearch(query);
                  onOpenChange(false);
                }}
                className="sf-btn sf-btn-line sf-btn-sm mt-4 w-full"
              >
                View all results
              </Link>
            </div>
          )}

          {!isLoading && query && answered === query && products.length === 0 && (
            <div className="px-6 py-12 text-center">
              <p className="font-display text-lg text-jade-800">No pieces found for &quot;{query}&quot;</p>
              <p className="mt-1 text-sm text-ink-muted">Try a colour, a material or a kind of piece.</p>
              <Link
                href={`/search?q=${encodeURIComponent(query)}`}
                onClick={() => {
                  saveSearch(query);
                  onOpenChange(false);
                }}
                className="sf-link mt-5"
              >
                Search anyway
              </Link>
            </div>
          )}

          {!query && (
            <div className="space-y-7 p-6">
              {recentSearches.length > 0 && (
                <div>
                  <p className="sf-eyebrow mb-3 flex items-center gap-2">
                    <TrendingUp className="h-3.5 w-3.5" strokeWidth={1.4} aria-hidden="true" />
                    Recent Searches
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {recentSearches.map((term, index) => (
                      <button key={index} onClick={() => setQuery(term)} className={chip}>
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <p className="sf-eyebrow mb-3">Popular Searches</p>
                <div className="flex flex-wrap gap-2">
                  {popularSearches.map((term) => (
                    <button key={term} onClick={() => setQuery(term)} className={chip}>
                      {term}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
