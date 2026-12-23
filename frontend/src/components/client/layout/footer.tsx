'use client';

import Link from 'next/link';
import { Facebook, Instagram, Twitter, Youtube, Globe, Mail, Phone, MapPin, type LucideIcon } from 'lucide-react';
import { useStoreSettings } from '@/hooks/use-store-settings';
import type { SocialNetwork } from '@/lib/contact';

const SOCIAL_ICONS: Record<SocialNetwork, LucideIcon> = {
  facebook: Facebook,
  instagram: Instagram,
  twitter: Twitter,
  youtube: Youtube,
  // lucide has no Pinterest mark
  pinterest: Globe,
};

export function Footer() {
  const { contact } = useStoreSettings();
  // pb-16 on phones keeps the last line clear of the fixed bottom navigation
  return (
    <footer className="text-neutral-300 pb-16 lg:pb-0" style={{ backgroundColor: '#7e1219' }}>
      {/* Main Footer Content */}
      <div className="max-w-7xl mx-auto px-6 py-16">
        <div className="grid gap-12 md:grid-cols-2 lg:grid-cols-4">
          {/* Brand */}
          <div>
            <Link href="/" className="inline-block text-xl font-light tracking-wider mb-6 text-white">
              VASUKRITI
            </Link>
            <p className="text-sm text-neutral-300 leading-relaxed">
              Handcrafted jewellery inspired by tradition, designed for today.
            </p>
          </div>

          {/* Shop */}
          <div>
            <h3 className="text-xs font-light tracking-widest mb-6 uppercase text-white">Shop</h3>
            <ul className="space-y-3 text-sm">
              <li>
                <Link href="/shop" className="text-neutral-300 hover:text-white transition-colors">
                  All Products
                </Link>
              </li>
              <li>
                <Link href="/shop?category=rings" className="text-neutral-300 hover:text-white transition-colors">
                  Rings
                </Link>
              </li>
              <li>
                <Link href="/shop?category=necklace" className="text-neutral-300 hover:text-white transition-colors">
                  Necklaces
                </Link>
              </li>
              <li>
                <Link href="/shop?category=earrings" className="text-neutral-300 hover:text-white transition-colors">
                  Earrings
                </Link>
              </li>
              <li>
                <Link href="/shop?category=bracelets" className="text-neutral-300 hover:text-white transition-colors">
                  Bracelets
                </Link>
              </li>
            </ul>
          </div>

          {/* Support */}
          <div>
            <h3 className="text-xs font-light tracking-widest mb-6 uppercase text-white">Support</h3>
            <ul className="space-y-3 text-sm">
              <li>
                <Link href="/contact" className="text-neutral-300 hover:text-white transition-colors">
                  Contact Us
                </Link>
              </li>
              <li>
                <Link href="/faq" className="text-neutral-300 hover:text-white transition-colors">
                  FAQs
                </Link>
              </li>
              <li>
                <Link href="/policies/shipping" className="text-neutral-300 hover:text-white transition-colors">
                  Shipping
                </Link>
              </li>
              <li>
                <Link href="/policies/returns" className="text-neutral-300 hover:text-white transition-colors">
                  Returns Policy
                </Link>
              </li>
              <li>
                <Link href="/policies/privacy" className="text-neutral-300 hover:text-white transition-colors">
                  Privacy Policy
                </Link>
              </li>
            </ul>
          </div>

          {/* Contact: from admin Settings; an empty field shows nothing */}
          <div>
            {(contact.phone || contact.email || contact.addressLines.length > 0) && (
              <>
                <h3 className="text-xs font-light tracking-widest mb-6 uppercase text-white">Contact</h3>
                <ul className="space-y-3 text-sm">
                  {contact.phone && (
                    <li>
                      <a
                        href={contact.phoneHref}
                        className="text-neutral-300 hover:text-white transition-colors flex items-center gap-2"
                      >
                        <Phone className="h-4 w-4" />
                        {contact.phone}
                      </a>
                    </li>
                  )}
                  {contact.email && (
                    <li>
                      <a
                        href={`mailto:${contact.email}`}
                        className="text-neutral-300 hover:text-white transition-colors flex items-center gap-2 break-all"
                      >
                        <Mail className="h-4 w-4 flex-shrink-0" />
                        {contact.email}
                      </a>
                    </li>
                  )}
                  {contact.addressLines.length > 0 && (
                    <li className="text-neutral-300 flex items-start gap-2">
                      <MapPin className="h-4 w-4 mt-0.5 flex-shrink-0" />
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
              </>
            )}

            {/* Social Media */}
            {contact.socialLinks.length > 0 && (
              <div className={contact.hasAny ? 'mt-8' : ''}>
                <h4 className="text-xs font-light tracking-widest mb-4 uppercase text-white">Follow Us</h4>
                <div className="flex gap-3">
                  {contact.socialLinks.map(({ network, label, url }) => {
                    const Icon = SOCIAL_ICONS[network];
                    return (
                      <a
                        key={network}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-neutral-300 hover:text-white transition-colors"
                        aria-label={label}
                      >
                        <Icon className="h-5 w-5" />
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Bar */}
      <div className="border-t border-neutral-600">
        <div className="max-w-7xl mx-auto px-6 py-6">
          <div className="flex flex-col items-center justify-between gap-4 md:flex-row text-xs text-neutral-300">
            {/* Built pages carry the build year; the visitor's clock sets it on load */}
            <p suppressHydrationWarning>© {new Date().getFullYear()} Vasukriti. All rights reserved.</p>
            <div className="flex gap-6">
              <Link href="/policies/terms" className="hover:text-white transition-colors">
                Terms
              </Link>
              <Link href="/policies/privacy" className="hover:text-white transition-colors">
                Privacy
              </Link>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
