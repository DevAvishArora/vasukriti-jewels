import { StorefrontRoot } from '@/components/emerald/storefront-root';

/** The sign-in and password pages wear the storefront's look, without its header and footer. */
export default function AuthLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <StorefrontRoot>{children}</StorefrontRoot>;
}
