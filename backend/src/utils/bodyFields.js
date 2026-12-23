/**
 * Helpers for writing request bodies into MongoDB safely.
 *
 * A key starting with '$' is a MongoDB operator ($set, $inc, $unset...) and a key containing '.'
 * is a path into a sub-document ('rating.average'). Neither ever belongs in a request body:
 * passed to an update they would write fields the request has no business touching.
 */

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;

/**
 * The first key, at any depth of objects and arrays, that starts with '$' or contains '.'.
 * @param {unknown} value
 * @returns {string|null} the key's path, e.g. 'rating.$inc', or null when there is none
 */
const findOperatorKey = (value, prefix = '') => {
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const found = findOperatorKey(item, `${prefix}[${index}]`);
      if (found) return found;
    }
    return null;
  }
  if (!isPlainObject(value)) return null;
  for (const [key, item] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (key.startsWith('$') || key.includes('.')) return path;
    const found = findOperatorKey(item, path);
    if (found) return found;
  }
  return null;
};

/**
 * Copies only the listed top-level fields that are present in the body. Anything else (server-owned
 * fields, ids, timestamps, fields the model does not have) is ignored, so a form that sends back the
 * whole document it loaded still saves.
 * @param {object} body
 * @param {readonly string[]} fields
 */
const pickFields = (body, fields) => {
  const picked = {};
  if (!isPlainObject(body)) return picked;
  for (const field of fields) {
    if (Object.hasOwn(body, field) && body[field] !== undefined) picked[field] = body[field];
  }
  return picked;
};

module.exports = { findOperatorKey, pickFields, isPlainObject };
