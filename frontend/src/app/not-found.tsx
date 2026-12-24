import Link from 'next/link';
import type { Metadata } from 'next';
import { ClientLayout } from '@/components/client/client-layout';
import { StorefrontRoot } from '@/components/emerald/storefront-root';
import { getCategories, getCodOffered, getPromoBar } from '@/lib/storefront-data';

export const metadata: Metadata = {
  title: 'Page not found | Vasukriti Jewels',
};

/** Any unknown address: keep the shop's header and footer, and offer a way back in. */
export default async function NotFound() {
  const [promoBar, categories, codOffered] = await Promise.all([getPromoBar(), getCategories(), getCodOffered()]);
  return (
    <StorefrontRoot>
      <ClientLayout promoBar={promoBar} categories={categories} codOffered={codOffered}>
        <section className="mx-auto max-w-3xl px-6 py-20 lg:py-28 text-center">
          {/* An empty mehrab: the frame the pieces live in, with nothing in it */}
          <div aria-hidden="true" className="mx-auto mb-10 h-56 w-40 sf-arch-frame">
            <div className="sf-arch h-full flex items-end justify-center bg-ivory-deep pb-6">
              <span className="font-display italic text-5xl text-gilt-700">404</span>
            </div>
          </div>
          <h1 className="sf-page-title">Page not found</h1>
          <div className="sf-ornament my-6" aria-hidden="true">
            <i />
          </div>
          <p className="mx-auto max-w-md text-ink-muted leading-relaxed">
            The page you are looking for has moved or no longer exists. The collection is a step away.
          </p>
          <div className="mt-10 flex flex-col sm:flex-row gap-3 justify-center">
            <Link href="/shop" className="sf-btn sf-btn-jade">
              Browse the shop
            </Link>
            <Link href="/" className="sf-btn sf-btn-line">
              Go home
            </Link>
          </div>
        </section>
      </ClientLayout>
    </StorefrontRoot>
  );
}
