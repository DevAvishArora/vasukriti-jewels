/**
 * Credentials the admin Settings page used to hold, and their removal from the database.
 *
 * The shop reads its Razorpay keys, webhook secret and mail login only from the server's
 * environment (Render). The Settings model once had fields for them (and for Stripe and a mail
 * provider the shop never used), and a stored value could still sit in the settings document
 * after those fields left the schema: a document read from MongoDB keeps fields the schema no
 * longer names. These are the sections removed, whole:
 *   paymentGateways.razorpay  { enabled, keyId, keySecret }
 *   paymentGateways.stripe    { enabled, publishableKey, secretKey }
 *   email                     { enabled, provider, smtp { host, port, secure, user, password },
 *                               sendgrid { apiKey }, mailgun { apiKey, domain }, fromEmail, fromName }
 *
 * removeStoredSettingsSecrets() unsets them in one idempotent update on the raw collection (a
 * mongoose update would drop paths the schema does not know). The server runs it once at boot,
 * and scripts/remove-settings-secrets.js runs it by hand with a dry run first. Neither ever
 * reads, prints or backs up a value: it only reports which section names were present.
 */
const REMOVED_SETTINGS_SECTIONS = Object.freeze(['paymentGateways.razorpay', 'paymentGateways.stripe', 'email']);

/** A filter matching settings documents that still hold any removed section. */
const holdsRemovedSection = () => ({ $or: REMOVED_SETTINGS_SECTIONS.map((path) => ({ [path]: { $exists: true } })) });

/**
 * Which removed sections the settings documents still hold, by name only.
 * @param {import('mongodb').Collection} collection the raw settings collection
 * @returns {Promise<{ documents: number, sections: string[] }>}
 */
const findStoredSettingsSecrets = async (collection) => {
  const sections = [];
  for (const path of REMOVED_SETTINGS_SECTIONS) {
    if ((await collection.countDocuments({ [path]: { $exists: true } })) > 0) sections.push(path);
  }
  return { documents: await collection.countDocuments(holdsRemovedSection()), sections };
};

/**
 * Unsets every removed section from every settings document. Safe to run any number of times.
 * @param {import('mongodb').Collection} collection the raw settings collection
 * @returns {Promise<{ modified: number, sections: string[] }>} how many documents changed, and the
 *   section names that were present (never their values)
 */
const removeStoredSettingsSecrets = async (collection) => {
  const { sections } = await findStoredSettingsSecrets(collection);
  if (sections.length === 0) return { modified: 0, sections };
  const unset = Object.fromEntries(REMOVED_SETTINGS_SECTIONS.map((path) => [path, '']));
  const result = await collection.updateMany(holdsRemovedSection(), { $unset: unset });
  return { modified: result.modifiedCount, sections };
};

module.exports = { REMOVED_SETTINGS_SECTIONS, findStoredSettingsSecrets, removeStoredSettingsSecrets };
