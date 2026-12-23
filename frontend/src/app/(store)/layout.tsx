import { ClientLayout } from '@/components/client/client-layout';
import { getCategories, getPromoBar } from '@/lib/storefront-data';

/**
 * Every storefront page's header, promotional bar, menus and footer. The bar and the Shop menu's
 * categories are read on the server (cached, see lib/server-api.ts) and arrive with the HTML; the
 * layout stays mounted while the shopper moves between pages, so they are not loaded again.
 */
export default async function StoreLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [promoBar, categories] = await Promise.all([getPromoBar(), getCategories()]);
  return (
    <ClientLayout promoBar={promoBar} categories={categories}>
      {children}
    </ClientLayout>
  );
}
