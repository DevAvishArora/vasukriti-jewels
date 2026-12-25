'use client';

import Link from 'next/link';
import { Facebook, Instagram, Twitter, Youtube, Globe, Mail, Phone, MapPin, type LucideIcon } from 'lucide-react';
import { useStoreSettings } from '@/hooks/use-store-settings';
import type { SocialNetwork } from '@/lib/contact';
import type { Category } from '@/types';

const SOCIAL_ICONS: Record<SocialNetwork, LucideIcon> = {
  facebook: Facebook,
  instagram: Instagram,
  twitter: Twitter,
  youtube: Youtube,
  // lucide has no Pinterest mark
  pinterest: Globe,
};

const heading = 'sf-eyebrow mb-5';
// On a touch screen every link is a 44 px row; with a mouse the list keeps its airy spacing
const link = 'inline-flex items-center pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-sm text-ivory/90 hover:text-gilt-300 transition-colors';
const list = 'space-y-3.5 pointer-coarse:space-y-0';

/**
 * The storefront footer, in the deepest emerald. Its Shop column lists the shop's own categories
 * (from the API); the contact column shows only what admin Settings holds.
 */
export function Footer({ categories = [] }: { readonly categories?: Category[] }) {
  const { contact } = useStoreSettings();
  const shopCategories = categories.filter((c) => c.isActive !== false).slice(0, 5);

  // pb-20 on phones keeps the last line clear of the fixed bottom navigation
  return (
    <footer className="on-jade bg-jade-900 text-ivory pb-20 lg:pb-0">
      <div className="mx-auto max-w-[1440px] px-6 lg:px-16 pt-16 lg:pt-[70px] pb-10">
        <div className="grid gap-12 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_1.2fr] lg:gap-10">
          <div>
            <Link href="/" className="inline-flex min-h-11 items-center font-display text-[2.125rem] leading-none text-gilt-300">
              Vasukriti
            </Link>
            <p className="mt-4 max-w-xs text-sm leading-[1.8] text-jade-300">
              Handcrafted jewellery inspired by tradition, designed for today.
            </p>
            {contact.socialLinks.length > 0 && (
              <div className="mt-6 flex gap-2">
                {contact.socialLinks.map(({ network, label, url }) => {
                  const Icon = SOCIAL_ICONS[network];
                  return (
                    <a
                      key={network}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex h-11 w-11 items-center justify-center rounded-full border border-gilt-500/60 text-gilt-300 hover:bg-gilt-500 hover:text-jade-900 transition-colors"
                      aria-label={label}
                    >
                      <Icon className="h-[18px] w-[18px]" strokeWidth={1.4} aria-hidden="true" />
                    </a>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <h3 className={heading}>Shop</h3>
            <ul className={list}>
              <li>
                <Link href="/shop" className={link}>
                  All Products
                </Link>
              </li>
              {shopCategories.map((category) => (
                <li key={category._id}>
                  <Link href={`/shop?category=${category.slug}`} className={link}>
                    {category.name}
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/shop?minPrice=0&maxPrice=1000" className={link}>
                  Gifts under ₹1,000
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className={heading}>Help</h3>
            <ul className={list}>
              <li>
                <Link href="/policies/shipping" className={link}>
                  Shipping
                </Link>
              </li>
              <li>
                {/* Guests and signed-in shoppers alike: the page offers both ways to an order */}
                <Link href="/find-order" className={link}>
                  Track order
                </Link>
              </li>
              <li>
                <Link href="/faq" className={link}>
                  FAQs
                </Link>
              </li>
              <li>
                <Link href="/contact" className={link}>
                  Contact Us
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className={heading}>About</h3>
            <ul className={list}>
              <li>
                <Link href="/about" className={link}>
                  Our story
                </Link>
              </li>
              <li>
                <Link href="/policies/returns" className={link}>
                  No-returns policy
                </Link>
              </li>
              <li>
                <Link href="/policies/privacy" className={link}>
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link href="/policies/terms" className={link}>
                  Terms
                </Link>
              </li>
            </ul>
          </div>

          {/* Contact: from admin Settings; an empty field shows nothing */}
          {(contact.phone || contact.email || contact.addressLines.length > 0) && (
            <div>
              <h3 className={heading}>Contact</h3>
              <ul className={`${list} text-sm`}>
                {contact.phone && (
                  <li>
                    <a href={contact.phoneHref} className={`${link} gap-2.5`}>
                      <Phone className="h-4 w-4 text-gilt-500" strokeWidth={1.4} aria-hidden="true" />
                      {contact.phone}
                    </a>
                  </li>
                )}
                {contact.email && (
                  <li>
                    <a href={`mailto:${contact.email}`} className={`${link} gap-2.5 break-all`}>
                      <Mail className="h-4 w-4 flex-shrink-0 text-gilt-500" strokeWidth={1.4} aria-hidden="true" />
                      {contact.email}
                    </a>
                  </li>
                )}
                {contact.addressLines.length > 0 && (
                  <li className="flex items-start gap-2.5 text-ivory/90">
                    <MapPin className="h-4 w-4 mt-0.5 flex-shrink-0 text-gilt-500" strokeWidth={1.4} aria-hidden="true" />
                    <span>
                      {contact.addressLines.map((line) => (
                        <span key={line} className="block">
                          {line}
                        </span>
                      ))}
                    </span>
                  </li>
                )}
              </ul>
            </div>
          )}
        </div>

        <div className="mt-14 pt-6 border-t border-jade-600 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-xs text-jade-300">
          {/* Built pages carry the build year; the visitor's clock sets it on load */}
          <p suppressHydrationWarning>© {new Date().getFullYear()} Vasukriti Jewels. All rights reserved.</p>
          <p>Prices include GST</p>
        </div>
      </div>
    </footer>
  );
}
