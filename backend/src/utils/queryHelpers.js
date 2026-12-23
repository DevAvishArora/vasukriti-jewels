/**
 * Helpers for turning untrusted query-string values into safe database input.
 */

const MAX_SEARCH_LENGTH = 100;
const MAX_LIMIT = 100;

/**
 * Escapes every RegExp metacharacter so user text is matched literally.
 * Also caps the length, so a long pattern cannot burn database CPU.
 * @param {unknown} value
 * @param {number} [maxLength]
 * @returns {string} '' when the value is not a non-empty string
 */
const escapeRegex = (value, maxLength = MAX_SEARCH_LENGTH) => {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

const toPositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

/**
 * Reads page and limit from a query string.
 * page is at least 1; limit is between 1 and maxLimit (100 by default).
 * @returns {{ page: number, limit: number, skip: number }}
 */
const parsePagination = (query = {}, { defaultLimit = 20, maxLimit = MAX_LIMIT } = {}) => {
  const page = toPositiveInt(query.page, 1);
  const limit = Math.min(toPositiveInt(query.limit, defaultLimit), maxLimit);
  return { page, limit, skip: (page - 1) * limit };
};

module.exports = { escapeRegex, parsePagination, MAX_LIMIT, MAX_SEARCH_LENGTH };
