'use client';

import Link from 'next/link';
import { useStoreSettings } from '@/hooks/use-store-settings';

/**
 * The shop's email, phone and address from admin Settings (GET /settings/public), for the
 * "contact us" boxes of the policy, privacy and terms pages. A field that is empty is left out;
 * with none set it points to the contact form, which always works. Nothing shows while loading.
 */
export function ContactDetailsBlock({ className = 'mt-4 p-6 bg-gray-50 border border-gray-200' }: { className?: string }) {
  const { contact, loading } = useStoreSettings();
  if (loading) return null;

  return (
    <div className={className} data-testid="contact-details">
      {contact.siteName && (
        <p className="mb-2">
          <strong>{contact.siteName}</strong>
        </p>
      )}
      {contact.email && (
        <p className="mb-1">
          Email:{' '}
          <a href={`mailto:${contact.email}`} className="underline hover:text-[#7e1219]">
            {contact.email}
          </a>
        </p>
      )}
      {contact.phone && (
        <p className="mb-1">
          Phone:{' '}
          <a href={contact.phoneHref} className="underline hover:text-[#7e1219]">
            {contact.phone}
          </a>
        </p>
      )}
      {contact.addressLines.length > 0 && <p>Address: {contact.addressLines.join(', ')}</p>}
      {!contact.hasAny && (
        <p>
          Send us a message from our{' '}
          <Link href="/contact" className="underline hover:text-[#7e1219]">
            contact page
          </Link>
          .
        </p>
      )}
    </div>
  );
}
