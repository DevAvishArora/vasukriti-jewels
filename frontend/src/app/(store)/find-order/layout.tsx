import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Find my order',
  description: 'Ordered without an account? Get a private link to your order by email.',
};

export default function FindOrderLayout({ children }: { readonly children: React.ReactNode }) {
  return children;
}
