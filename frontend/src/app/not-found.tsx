import Link from 'next/link';
import type { Metadata } from 'next';
import { ClientLayout } from '@/components/client/client-layout';

export const metadata: Metadata = {
  title: 'Page not found | Vasukriti Jewels',
};

/** Any unknown address: keep the shop's header and footer, and offer a way back in. */
export default function NotFound() {
  return (
    <ClientLayout>
      <div className="max-w-xl mx-auto px-4 py-24 text-center space-y-6">
        <p className="text-xs uppercase tracking-wider text-gray-500">Error 404</p>
        <h1 className="text-3xl font-light tracking-wide text-gray-900">Page not found</h1>
        <p className="text-gray-600 font-light">
          The page you are looking for has moved or no longer exists.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/shop"
            className="bg-[#7e1219] text-white px-6 py-3 text-sm uppercase tracking-wider hover:bg-[#6a0f15] transition-colors"
          >
            Browse the shop
          </Link>
          <Link
            href="/"
            className="border border-gray-900 text-gray-900 px-6 py-3 text-sm uppercase tracking-wider hover:bg-gray-50 transition-colors"
          >
            Go home
          </Link>
        </div>
      </div>
    </ClientLayout>
  );
}
