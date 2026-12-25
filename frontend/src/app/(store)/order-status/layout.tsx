import type { Metadata } from 'next';

// A private order page: never indexed, and no Referer leaves it (the link's token is after '#',
// which browsers never send, but the page itself has nothing to share)
export const metadata: Metadata = {
  title: 'Your order',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function OrderStatusLayout({ children }: { readonly children: React.ReactNode }) {
  return children;
}
