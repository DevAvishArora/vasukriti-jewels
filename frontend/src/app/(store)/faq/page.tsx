'use client';

import { useState, useMemo, useEffect } from 'react';
import { Search, Package, Truck, RotateCcw, ShoppingBag, User, ChevronDown, HelpCircle, CreditCard } from 'lucide-react';
import { FadeIn } from '@/components/transitions';
import axiosInstance from '@/lib/axios-instance';
import { useStoreSettings } from '@/hooks/use-store-settings';

interface FAQ {
  _id: string;
  question: string;
  answer: string;
  category: string;
  order: number;
  isActive: boolean;
  isDraft: boolean;
  tags: string[];
}

interface CategoryData {
  category: string;
  icon: any;
  questions: FAQ[];
}

// Category icon mapping
const categoryIcons: Record<string, any> = {
  general: HelpCircle,
  shipping: Truck,
  returns: RotateCcw,
  payment: CreditCard,
  products: Package,
  orders: ShoppingBag,
  account: User,
};

// Category label mapping
const categoryLabels: Record<string, string> = {
  general: 'General',
  shipping: 'Shipping & Delivery',
  returns: 'Returns',
  payment: 'Payment',
  products: 'Products',
  orders: 'Orders',
  account: 'Account & Support',
};

export default function FAQPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [openItem, setOpenItem] = useState<string | null>(null);
  const [faqs, setFaqs] = useState<FAQ[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The shop's phone and email from admin Settings; an empty one is not offered
  const { contact } = useStoreSettings();

  useEffect(() => {
    fetchFAQs();
  }, []);

  const fetchFAQs = async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await axiosInstance.get('/cms/faq/active');
      setFaqs(response.data.data || []);
    } catch (error) {
      console.error('Error fetching FAQs:', error);
      setError('Failed to load FAQs. Please try again later.');
    } finally {
      setLoading(false);
    }
  };

  // Group FAQs by category
  const faqData: CategoryData[] = useMemo(() => {
    const grouped: Record<string, FAQ[]> = {};
    
    faqs.forEach((faq) => {
      if (!grouped[faq.category]) {
        grouped[faq.category] = [];
      }
      grouped[faq.category].push(faq);
    });

    return Object.keys(grouped).map((category) => ({
      category: categoryLabels[category] || category,
      icon: categoryIcons[category] || HelpCircle,
      questions: grouped[category].sort((a, b) => a.order - b.order),
    }));
  }, [faqs]);

  const filteredFAQs = useMemo(() => {
    if (!searchQuery.trim()) return faqData;

    const query = searchQuery.toLowerCase();
    return faqData
      .map((category) => ({
        ...category,
        questions: category.questions.filter(
          (faq) =>
            faq.question.toLowerCase().includes(query) ||
            faq.answer.toLowerCase().includes(query)
        ),
      }))
      .filter((category) => category.questions.length > 0);
  }, [searchQuery, faqData]);

  return (
    <>
    <div className="min-h-screen">
      {/* Hero Section */}
      <section className="bg-ivory py-16">
        <div className="container mx-auto px-4 text-center">
          <FadeIn delay={0.1}>
            <h1 className="font-display font-normal text-jade-800 text-4xl md:text-5xl mb-4">
              Frequently Asked Questions
            </h1>
          </FadeIn>
          <FadeIn delay={0.3}>
            <p className="text-lg text-ink-muted max-w-2xl mx-auto mb-8">
              Find answers to common questions about our products, orders, and services
            </p>
          </FadeIn>
          
          {/* Search Bar */}
          <FadeIn delay={0.5}>
            <div className="max-w-2xl mx-auto relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-ink-muted" strokeWidth={1.5} />
            <input
              type="text"
              placeholder="Search for answers..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-12 pr-4 h-14 text-lg border border-rule focus:border-jade-800 focus:outline-none transition-colors"
            />
          </div>
          </FadeIn>
        </div>
      </section>

      {/* FAQ Content */}
      <section className="py-16">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto">
            {loading ? (
              <div className="text-center py-12">
                <div className="inline-block h-12 w-12 animate-spin rounded-full border-4 border-solid border-jade-800 border-r-transparent mb-4"></div>
                <p className="text-ink-muted">Loading FAQs...</p>
              </div>
            ) : error ? (
              <div className="text-center py-12">
                <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <HelpCircle className="h-8 w-8 text-ruby" strokeWidth={1.5} />
                </div>
                <h3 className="font-display font-normal text-jade-800 text-xl mb-2">
                  Unable to Load FAQs
                </h3>
                <p className="text-ink-muted mb-4">{error}</p>
                <button
                  onClick={fetchFAQs}
                  className="px-6 py-2 bg-jade-800 text-white hover:bg-opacity-90 transition-colors uppercase tracking-wider text-sm"
                >
                  Try Again
                </button>
              </div>
            ) : filteredFAQs.length > 0 ? (
              <div className="space-y-8">
                {filteredFAQs.map((category) => {
                  const Icon = category.icon;
                  return (
                    <div key={category.category} className="space-y-4">
                      <div className="flex items-center gap-3 mb-4">
                        <div className="w-10 h-10 bg-jade-800 flex items-center justify-center">
                          <Icon className="h-5 w-5 text-white" strokeWidth={1.5} />
                        </div>
                        <h2 className="font-display font-normal text-jade-800 text-2xl">
                          {category.category}
                        </h2>
                      </div>
                      <div className="space-y-2">
                        {category.questions.map((faq) => {
                          const itemId = `${category.category}-${faq._id}`;
                          const isOpen = openItem === itemId;
                          
                          return (
                            <div
                              key={faq._id}
                              className="bg-paper border border-rule overflow-hidden"
                            >
                              <button
                                onClick={() => setOpenItem(isOpen ? null : itemId)}
                                className="w-full px-6 py-4 flex items-center justify-between text-left hover:bg-ivory transition-colors"
                              >
                                <span className="text-ink">
                                  {faq.question}
                                </span>
                                <ChevronDown
                                  className={`h-5 w-5 text-ink-muted transition-transform flex-shrink-0 ml-4 ${
                                    isOpen ? 'rotate-180' : ''
                                  }`}
                                  strokeWidth={1.5}
                                />
                              </button>
                              {isOpen && (
                                <div className="px-6 pb-4 text-ink-muted leading-relaxed">
                                  {faq.answer}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-center py-12">
                <Search className="h-16 w-16 text-jade-300 mx-auto mb-4" strokeWidth={1.5} />
                <h3 className="font-display font-normal text-jade-800 text-xl mb-2">
                  No results found
                </h3>
                <p className="text-ink-muted">
                  Try searching with different keywords or browse all categories
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Still Have Questions */}
      <section className="py-16 bg-ivory">
        <div className="container mx-auto px-4 text-center">
          <h2 className="font-display font-normal text-jade-800 text-2xl md:text-3xl mb-4">
            Still Have Questions?
          </h2>
          <p className="text-ink-muted mb-6 max-w-2xl mx-auto">
            Can&apos;t find the answer you&apos;re looking for? Our customer support team is here to help.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <a
              href="/contact"
              className="inline-flex items-center justify-center px-8 py-3 bg-jade-800 text-white hover:bg-opacity-90 transition-colors uppercase tracking-wider text-sm"
            >
              Contact Support
            </a>
            {contact.phone && (
              <a
                href={contact.phoneHref}
                className="inline-flex items-center justify-center px-8 py-3 border border-jade-800 text-ink hover:bg-jade-800 hover:text-white transition-colors uppercase tracking-wider text-sm"
              >
                Call Us: {contact.phone}
              </a>
            )}
            {contact.email && (
              <a
                href={`mailto:${contact.email}`}
                className="inline-flex items-center justify-center px-8 py-3 border border-jade-800 text-ink hover:bg-jade-800 hover:text-white transition-colors tracking-wider text-sm break-all"
              >
                {contact.email}
              </a>
            )}
          </div>
        </div>
      </section>
    </div>
    </>
  );
}
