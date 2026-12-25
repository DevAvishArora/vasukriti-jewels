/**
 * Phone numbers on the storefront's forms, checked exactly as the backend checks them
 * (backend/src/utils/phone.js): libphonenumber-js with its "mobile" metadata, so only a mobile
 * number of its country is valid, and the number is sent and stored as E.164 (+919876543210).
 *
 * A number typed without a country code belongs to the country chosen in the field (India by
 * default). Numbers saved before E.164 (10 digits, no +91) still read and display as Indian.
 */
import {
  AsYouType,
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode,
} from 'libphonenumber-js/mobile';

export type { CountryCode };

export const DEFAULT_COUNTRY: CountryCode = 'IN';

export interface PhoneCountry {
  code: CountryCode;
  /** The calling code without the plus, e.g. "91". */
  dial: string;
  name: string;
}

/** Shown first in the list: India, then the countries Indian families most often live in. */
const PINNED: CountryCode[] = ['IN', 'AE', 'US', 'GB', 'SA', 'SG', 'CA', 'AU', 'QA', 'KW', 'OM', 'NP'];

let countries: PhoneCountry[] | null = null;

/** Every country libphonenumber knows, named in English: the pinned ones first, then A to Z. */
export function phoneCountries(): PhoneCountry[] {
  if (countries) return countries;
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    names = null;
  }
  const all = getCountries().map((code) => ({
    code,
    dial: getCountryCallingCode(code),
    name: names?.of(code) ?? code,
  }));
  const pinned = PINNED.map((code) => all.find((c) => c.code === code)).filter((c): c is PhoneCountry => !!c);
  const rest = all.filter((c) => !PINNED.includes(c.code)).sort((a, b) => a.name.localeCompare(b.name));
  countries = [...pinned, ...rest];
  return countries;
}

/** Whether `code` is a country the field can offer. */
export function isPhoneCountry(code: string): code is CountryCode {
  return phoneCountries().some((c) => c.code === code);
}

/** Countries whose name, ISO code or calling code matches what was typed in the list's search. */
export function searchCountries(query: string): PhoneCountry[] {
  const q = query.trim().toLowerCase().replace(/^\+/, '');
  if (!q) return phoneCountries();
  return phoneCountries().filter(
    (c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q || c.dial.startsWith(q)
  );
}

/** Digits, spaces, a leading +, brackets, dots and dashes: the characters a phone number may have. */
const PHONE_CHARACTERS = /^\+?[\d\s().-]{6,30}$/;

/**
 * The number in E.164 when it is a valid mobile number, else null. `national` may also carry
 * its own country code (+44 ...), which then wins over `country`.
 */
export function toE164(country: CountryCode, national: string): string | null {
  const text = national.trim();
  if (!PHONE_CHARACTERS.test(text)) return null;
  const parsed = parsePhoneNumberFromString(text, country);
  if (!parsed || !parsed.isValid()) return null;
  return parsed.number;
}

/**
 * A stored or pasted number split for the field: its country and the national part. A number
 * without a code is read as Indian; an unreadable one is kept as typed, so nothing is lost.
 */
export function splitPhone(value: string | null | undefined, fallback: CountryCode = DEFAULT_COUNTRY): { country: CountryCode; national: string } {
  const text = (value ?? '').trim();
  if (!text) return { country: fallback, national: '' };
  const parsed = parsePhoneNumberFromString(text, fallback);
  if (parsed?.country && isPhoneCountry(parsed.country)) {
    // The number without its trunk prefix (98765 43210, not 098765 43210): the code is beside it
    return { country: parsed.country, national: parsed.formatNational().replace(/^0\s?/, '') };
  }
  return { country: fallback, national: text };
}

/** A number for reading: "+91 98765 43210". Anything unreadable is shown as stored. */
export function formatPhone(value: string | null | undefined): string {
  const text = (value ?? '').trim();
  if (!text) return '';
  const parsed = parsePhoneNumberFromString(text, DEFAULT_COUNTRY);
  return parsed?.isValid() ? parsed.formatInternational() : text;
}

/** The national part formatted as the shopper types it ("98765 43210"). */
export function formatAsTyped(country: CountryCode, national: string): string {
  // Deleting a space or bracket the formatter added would re-add it: leave such input alone
  if (/[^\d+\s]/.test(national)) return national;
  return new AsYouType(country).input(national);
}

/** What is wrong with the number, or null when it is fine (an empty optional one is fine). */
export function phoneProblem(country: CountryCode, national: string, required: boolean): string | null {
  if (!national.trim()) return required ? 'Please enter your mobile number' : null;
  if (toE164(country, national) === null) {
    return country === 'IN' && !national.trim().startsWith('+')
      ? 'Please enter a valid 10-digit mobile number'
      : 'Please enter a valid mobile number for the chosen country';
  }
  return null;
}

/*
 * A phone field's value in a form is one string: "+<calling code> <national part>" as typed
 * ("+91 98765 43210"), or "" when nothing is typed. Validation and the E.164 sent to the server
 * are derived from it, so the form libraries see a plain string field.
 */

/** The form value for a country and what was typed. */
export function phoneFieldValue(country: CountryCode, national: string): string {
  const text = national.trim();
  if (!text) return '';
  if (text.startsWith('+')) return text;
  return `+${getCountryCallingCode(country)} ${text}`;
}

/** The E.164 number for a form value (or a stored number), or null when it is not valid. */
export function phoneValueToE164(value: string | null | undefined): string | null {
  const text = (value ?? '').trim();
  if (!text) return null;
  return toE164(DEFAULT_COUNTRY, text);
}

/** What is wrong with a form value, or null when it is fine. */
export function phoneValueProblem(value: string | null | undefined, required: boolean): string | null {
  const text = (value ?? '').trim();
  if (!text) return required ? 'Please enter your mobile number' : null;
  if (phoneValueToE164(text) !== null) return null;
  const indian = !text.startsWith('+') || text.startsWith('+91 ') || /^\+91\d/.test(text);
  return indian ? 'Please enter a valid 10-digit mobile number' : 'Please enter a valid mobile number for the chosen country';
}
