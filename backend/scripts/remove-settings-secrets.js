/**
 * Remove the payment and mail credential fields an older admin Settings page stored.
 *
 * The shop reads its Razorpay keys, webhook secret and mail login only from the environment
 * (Render). Older versions of the Settings page could store a Razorpay key secret, a Stripe secret
 * key and mail passwords / API keys in the settings document. This unsets those sections
 * (src/utils/settingsSecrets.js lists them). The server also runs the same idempotent unset once
 * at boot, so this script is for doing it by hand, or checking it was done.
 *
 * Safe by default:
 *   - Dry run unless --apply is given: prints which sections are present, by name only.
 *   - Refuses to run unless --confirm-db=<name> equals the connected database's name.
 *   - Never reads out, prints or backs up a value: a backup of credentials would be a new copy of
 *     them, and the real values are kept in Render. Nothing is lost that is needed: the app has not
 *     read these fields since the keys moved to the environment.
 *   - Idempotent: running it again changes nothing.
 *
 * Usage (MONGODB_URI comes from the environment, never from this file):
 *   node scripts/remove-settings-secrets.js --confirm-db=vasukriti            # dry run
 *   node scripts/remove-settings-secrets.js --confirm-db=vasukriti --apply    # remove
 */
const mongoose = require('mongoose');
const { findStoredSettingsSecrets, removeStoredSettingsSecrets } = require('../src/utils/settingsSecrets');

/** The options this script understands, from process.argv-style arguments. */
const parseArgs = (argv) => {
  const confirm = argv.find((arg) => arg.startsWith('--confirm-db='));
  return { confirmDb: confirm ? confirm.slice('--confirm-db='.length) : '', apply: argv.includes('--apply') };
};

/**
 * Checks the database name, then reports (dry run) or removes (--apply) the stored sections.
 * @param {import('mongoose').Connection} connection an open connection
 * @param {string[]} argv command-line arguments
 * @param {(line: string) => void} [print]
 * @returns {Promise<{ applied: boolean, sections: string[], modified: number }>}
 */
const run = async (connection, argv, print = console.log) => {
  const { confirmDb, apply } = parseArgs(argv);
  const dbName = connection.db.databaseName;
  if (!confirmDb || confirmDb !== dbName) {
    throw new Error(`Refusing to run: pass --confirm-db=${dbName} to confirm the database`);
  }
  const collection = connection.collection('settings');
  if (!apply) {
    const { documents, sections } = await findStoredSettingsSecrets(collection);
    print(
      sections.length === 0
        ? `Dry run on ${dbName}: no stored credential sections; nothing to do.`
        : `Dry run on ${dbName}: ${documents} settings document(s) hold ${sections.join(', ')}. Run again with --apply to remove them.`
    );
    return { applied: false, sections, modified: 0 };
  }
  const { modified, sections } = await removeStoredSettingsSecrets(collection);
  print(
    modified === 0
      ? `${dbName}: nothing to remove.`
      : `${dbName}: removed ${sections.join(', ')} from ${modified} settings document(s).`
  );
  return { applied: true, sections, modified };
};

if (require.main === module) {
  (async () => {
    if (!process.env.MONGODB_URI) {
      console.error('Set MONGODB_URI in the environment first.');
      process.exit(2);
    }
    await mongoose.connect(process.env.MONGODB_URI);
    try {
      await run(mongoose.connection, process.argv.slice(2));
    } finally {
      await mongoose.disconnect();
    }
  })().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = { run, parseArgs };
