// Control characters (tab, newline, carriage return…) and backslashes: browsers drop or rewrite
// them, which turns '/\t/evil.example' or '/\\evil.example' into a link to another site
const UNSAFE_CHARACTERS = /[\u0000-\u001f\\]/;

/**
 * `value` as a path on this site (pathname + search + hash), or null when it is not one.
 * Used for ?redirect after login, so a crafted link cannot send a shopper to another site.
 * The value is parsed against `origin` and must resolve to that same origin; the normalised
 * path is returned, never the raw value.
 */
export function safePath(value: string | null | undefined, origin: string): string | null {
  if (!value || !value.startsWith('/')) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return null;
  }
  if (UNSAFE_CHARACTERS.test(value) || UNSAFE_CHARACTERS.test(decoded)) return null;

  let url: URL;
  try {
    url = new URL(value, origin);
  } catch {
    return null;
  }
  if (url.origin !== new URL(origin).origin) return null;

  const path = `${url.pathname}${url.search}${url.hash}`;
  if (path.startsWith('//')) return null;
  return path;
}
