/** The shopper's last searches, kept in this browser (localStorage 'recentSearches'), newest first. */
const KEY = 'recentSearches';
const MAX = 5;

/** The saved searches; a damaged value (edited by hand, an old format) is dropped, never thrown. */
export function readRecentSearches(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((term): term is string => typeof term === 'string').slice(0, MAX) : [];
  } catch {
    localStorage.removeItem(KEY);
    return [];
  }
}

/**
 * Puts a search first in the list and returns the new list. Used by the search dialog and by the
 * placeholder panel that stands in while the dialog's code loads, so a search is remembered
 * whichever of the two took it.
 */
export function rememberSearch(term: string): string[] {
  const query = term.trim();
  const current = readRecentSearches();
  if (!query) return current;
  const updated = [query, ...current.filter((saved) => saved !== query)].slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(updated));
  } catch {
    // Storage full or blocked (private mode): the search still runs, it is only not remembered
  }
  return updated;
}
