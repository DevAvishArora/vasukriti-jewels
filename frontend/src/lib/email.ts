/**
 * Email addresses, checked with the same function the backend uses (validator's isEmail, as
 * express-validator's isEmail() calls it with no options): a form never says "fine" to an
 * address the server will refuse, or the other way round. It accepts plus-addresses and long
 * top-level domains (meera+gifts@example.store).
 */
import isEmail from 'validator/lib/isEmail.js';

export const EMAIL_MESSAGE = 'Please enter a valid email address, like name@example.com';

export function isValidEmail(value: string | null | undefined): boolean {
  const text = (value ?? '').trim();
  return text.length > 0 && text.length <= 254 && isEmail(text);
}

/** What is wrong with the address, or null when it is fine (an empty optional one is fine). */
export function emailProblem(value: string | null | undefined, required = true): string | null {
  const text = (value ?? '').trim();
  if (!text) return required ? 'Please enter your email address' : null;
  return isValidEmail(text) ? null : EMAIL_MESSAGE;
}
