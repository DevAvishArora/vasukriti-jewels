/**
 * The shop's contact details, as the owner enters them in admin Settings and GET /settings/public
 * returns them. Every place on the storefront that shows a phone, email, address or social link
 * reads them through contactFrom, so an empty field is left out everywhere, never replaced by a
 * placeholder.
 */

export interface PublicContactSettings {
  siteName?: string;
  contactEmail?: string;
  contactPhone?: string;
  address?: { street?: string; city?: string; state?: string; zipCode?: string; country?: string };
  socialMedia?: { facebook?: string; instagram?: string; twitter?: string; youtube?: string; pinterest?: string };
}

export type SocialNetwork = 'facebook' | 'instagram' | 'twitter' | 'youtube' | 'pinterest';

export interface SocialLink {
  network: SocialNetwork;
  label: string;
  url: string;
}

export interface ContactDetails {
  /** The shop's name, or '' when none is set. */
  siteName: string;
  email: string;
  phone: string;
  /** The phone as a tel: link, or '' when there is no phone. */
  phoneHref: string;
  /**
   * The address, one line per non-empty part: street, then "city, state zip", then country.
   * Empty when there is neither a street nor a city, state or zip code.
   */
  addressLines: string[];
  socialLinks: SocialLink[];
  /** Whether there is any email, phone or address to show. */
  hasAny: boolean;
}

const SOCIAL_LABELS: Record<SocialNetwork, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  twitter: 'Twitter',
  youtube: 'YouTube',
  pinterest: 'Pinterest',
};

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** The address as an http(s) web address, or '' for anything else (javascript:, relative, junk). */
export function safeWebUrl(value: unknown): string {
  const candidate = text(value);
  if (!candidate) return '';
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

/** A tel: link for a phone number as typed ("+91 22 4000 1234" -> "tel:+912240001234"). */
export function phoneHref(phone: string): string {
  const dial = phone.replace(/[^\d+]/g, '');
  return /\d/.test(dial) ? `tel:${dial}` : '';
}

/** The contact details from public settings; every field is '' or empty when not set. */
export function contactFrom(settings: PublicContactSettings | null | undefined): ContactDetails {
  const email = text(settings?.contactEmail);
  const phone = text(settings?.contactPhone);
  const address = settings?.address ?? {};
  const cityLine = [text(address.city), [text(address.state), text(address.zipCode)].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(', ');
  // A country alone is not an address (older databases default it to 'India'): show none then
  const addressLines =
    text(address.street) || cityLine ? [text(address.street), cityLine, text(address.country)].filter(Boolean) : [];
  const social = settings?.socialMedia ?? {};
  const socialLinks = (Object.keys(SOCIAL_LABELS) as SocialNetwork[])
    .map((network) => ({ network, label: SOCIAL_LABELS[network], url: safeWebUrl(social[network]) }))
    .filter((link) => link.url !== '');
  return {
    siteName: text(settings?.siteName),
    email,
    phone,
    phoneHref: phone ? phoneHref(phone) : '',
    addressLines,
    socialLinks,
    hasAny: Boolean(email || phone || addressLines.length > 0),
  };
}

/** The contact fields of the admin Settings form, as PUT /settings receives them. */
export interface ContactSettingsInput {
  siteName?: string;
  contactEmail?: string;
  contactPhone?: string;
  address?: PublicContactSettings['address'];
  socialMedia?: PublicContactSettings['socialMedia'];
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Digits, spaces, brackets, dashes and one leading +, with 7 to 15 digits (settings.routes.js). */
export function isContactPhone(value: string): boolean {
  return /^\+?[\d\s()-]+$/.test(value) && /^\d{7,15}$/.test(value.replace(/\D/g, ''));
}

/**
 * The admin form's errors for the contact fields, keyed by field path ('contactEmail',
 * 'socialMedia.instagram', ...), with the rules PUT /settings applies. Empty fields are allowed.
 */
export function contactSettingsErrors(values: ContactSettingsInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (values.siteName !== undefined && !text(values.siteName)) errors.siteName = 'Site name cannot be empty';
  else if (text(values.siteName).length > 100) errors.siteName = 'Site name must be at most 100 characters';
  const email = text(values.contactEmail);
  if (email && !EMAIL.test(email)) errors.contactEmail = 'Please provide a valid contact email';
  const phone = text(values.contactPhone);
  if (phone && !isContactPhone(phone)) errors.contactPhone = 'Please provide a valid contact phone number';
  for (const [key, value] of Object.entries(values.address ?? {})) {
    if (text(value).length > 200) errors[`address.${key}`] = 'Address fields must be at most 200 characters';
  }
  for (const network of Object.keys(SOCIAL_LABELS) as SocialNetwork[]) {
    const value = text(values.socialMedia?.[network]);
    if (value && !safeWebUrl(value)) {
      errors[`socialMedia.${network}`] = 'Social links must be full web addresses starting with https://';
    }
  }
  return errors;
}
