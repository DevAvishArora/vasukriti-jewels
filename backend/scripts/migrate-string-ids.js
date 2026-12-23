/**
 * Convert ids and dates that an import stored as strings back to their real types.
 *
 * scripts/import-data.js inserted JSON straight into the collections, so ids that should be
 * ObjectIds (every _id, and refs such as products.category) and dates that should be Dates
 * (createdAt, coupons.validUntil, orders.statusHistory[].timestamp, ...) are plain strings.
 * Mongoose then matches nothing: an ObjectId never equals a string, and a Date never compares
 * with a string, so category pages, coupon redemption and date-range queries come back empty.
 *
 * What it converts, using each model's schema to know which paths are ObjectId or Date:
 *   - A string _id of 24 lower-case hex characters → that ObjectId. The document is re-inserted
 *     under the new _id, because MongoDB cannot change an _id in place.
 *   - An ObjectId-typed path (refs, arrays of refs, sub-document _ids) holding such a string.
 *   - A Date-typed path (also inside sub-documents and arrays) holding a string in the exact
 *     format Date#toISOString() writes, e.g. 2026-01-12T08:11:28.539Z. Skip with --no-dates.
 * What it only reports, never changes:
 *   - Upper-case hex ids (MongoDB would store them as a different, lower-case id).
 *   - Other string _ids, and a string _id whose ObjectId already exists (a conflict to settle by hand).
 *   - Collections that no model describes.
 *
 * Safe by default:
 *   - Dry run unless --apply is given: prints the per-collection counts it would change.
 *   - Refuses to run unless --confirm-db=<name> equals the connected database's name.
 *   - Before applying, writes every document it will change, as it was, to
 *     backups/string-ids-<db>-<timestamp>.json (Extended JSON, so types survive; mode 600).
 *     The backup can hold customer data (orders, users): keep it on this machine, delete it once
 *     the migration is verified, and never share it.
 *   - Writes are guarded against the app editing the same document while this runs: an update sets
 *     only the converted fields, each only while it still holds the value that was read; a re-insert
 *     for a new _id goes ahead only if the deleted document is exactly the one read. Anything else is
 *     skipped and listed; run the script again to pick it up.
 *   - Failed writes are logged as an error code and index name only, never the database's message
 *     (a duplicate-key message quotes customer values such as emails).
 *   - --restore=<backup file> puts back each document that still holds exactly what the migration
 *     wrote. Documents changed since are skipped unless --force-restore is given; documents deleted
 *     since are never recreated.
 *
 * Usage (MONGODB_URI comes from the environment, never from this file):
 *   node scripts/migrate-string-ids.js --confirm-db=vasukriti                       # dry run
 *   node scripts/migrate-string-ids.js --confirm-db=vasukriti --apply               # backup + apply
 *   node scripts/migrate-string-ids.js --confirm-db=vasukriti --no-dates --apply    # ids only
 *   node scripts/migrate-string-ids.js --confirm-db=vasukriti --restore=backups/<file>.json --apply
 *   node scripts/migrate-string-ids.js --confirm-db=vasukriti --restore=backups/<file>.json --force-restore --apply
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const { EJSON } = mongoose.mongo.BSON;
const { ObjectId } = mongoose.Types;

const HEX_ID = /^[0-9a-f]{24}$/;
const ANY_CASE_HEX_ID = /^[0-9a-f]{24}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** True for a string Date#toISOString() could have written (and that round-trips to itself). */
const isIsoDateString = (value) => {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === value;
};

/**
 * Every ObjectId and Date path of a schema, as segments where '$' means "each array element".
 * The root _id is left out (it needs a re-insert, not an update); sub-document _ids are kept.
 * @returns {{ segments: string[], kind: 'id' | 'date' }[]}
 */
const schemaTargets = (schema, isRoot = true) => {
  const targets = [];
  schema.eachPath((pathName, type) => {
    if (isRoot && pathName === '_id') return;
    const segments = pathName.split('.');
    if (type.instance === 'ObjectId') targets.push({ segments, kind: 'id' });
    else if (type.instance === 'Date') targets.push({ segments, kind: 'date' });
    else if (type.$isMongooseDocumentArray && type.schema) {
      for (const child of schemaTargets(type.schema, false)) {
        targets.push({ segments: [...segments, '$', ...child.segments], kind: child.kind });
      }
    } else if (type.instance === 'Array' && type.embeddedSchemaType) {
      const inner = type.embeddedSchemaType.instance;
      if (inner === 'ObjectId') targets.push({ segments: [...segments, '$'], kind: 'id' });
      else if (inner === 'Date') targets.push({ segments: [...segments, '$'], kind: 'date' });
    } else if (type.schema) {
      // A single nested sub-document (e.g. orders.shippingAddress)
      for (const child of schemaTargets(type.schema, false)) {
        targets.push({ segments: [...segments, ...child.segments], kind: child.kind });
      }
    }
  });
  return targets;
};

/** A deep copy that keeps ObjectIds, Dates and other BSON types. */
const cloneDoc = (doc) => EJSON.parse(EJSON.stringify(doc, { relaxed: false }), { relaxed: false });

/**
 * Converts one raw document in a copy. Does not touch the database.
 * @returns {{ doc: object, changed: boolean, newId: unknown, ids: number, dates: number,
 *   rootId: boolean, upperHex: string[], otherStringId: boolean }}
 */
const convertDocument = (original, targets, { dates = true } = {}) => {
  const doc = cloneDoc(original);
  const result = { doc, changed: false, newId: doc._id, ids: 0, dates: 0, rootId: false, upperHex: [], otherStringId: false };

  const convertValue = (value, kind, label) => {
    if (typeof value !== 'string') return value;
    if (kind === 'id') {
      if (HEX_ID.test(value)) {
        result.ids += 1;
        return new ObjectId(value);
      }
      if (ANY_CASE_HEX_ID.test(value)) result.upperHex.push(label);
      return value;
    }
    if (dates && isIsoDateString(value)) {
      result.dates += 1;
      return new Date(value);
    }
    return value;
  };

  const walk = (node, segments, label, kind) => {
    if (node === null || typeof node !== 'object') return;
    const [segment, ...rest] = segments;
    if (segment === '$') {
      if (!Array.isArray(node)) return;
      node.forEach((element, index) => {
        const elementLabel = `${label}[${index}]`;
        if (rest.length) walk(element, rest, elementLabel, kind);
        else node[index] = convertValue(element, kind, elementLabel);
      });
      return;
    }
    if (Array.isArray(node) || !Object.prototype.hasOwnProperty.call(node, segment)) return;
    const childLabel = label ? `${label}.${segment}` : segment;
    if (rest.length) walk(node[segment], rest, childLabel, kind);
    else node[segment] = convertValue(node[segment], kind, childLabel);
  };

  for (const { segments, kind } of targets) walk(doc, segments, '', kind);

  if (typeof doc._id === 'string') {
    if (HEX_ID.test(doc._id)) {
      result.rootId = true;
      result.newId = new ObjectId(doc._id);
      doc._id = result.newId;
    } else if (ANY_CASE_HEX_ID.test(doc._id)) {
      result.upperHex.push('_id');
    } else {
      result.otherStringId = true;
    }
  }

  result.changed = result.rootId || result.ids > 0 || result.dates > 0;
  return result;
};

/** The models whose collections this database holds, one entry per collection. */
const modelsByCollection = (connection) => {
  const byName = new Map();
  for (const model of Object.values(connection.models)) {
    byName.set(model.collection.collectionName, model);
  }
  return byName;
};

/**
 * Reads every collection a model describes and works out what would change.
 * @returns {Promise<{ collections: object[], unmodelled: string[] }>}
 */
const scan = async (connection, { dates = true } = {}) => {
  const db = connection.db;
  const existing = (await db.listCollections({}, { nameOnly: true }).toArray())
    .map((c) => c.name)
    .filter((name) => !name.startsWith('system.'));
  const models = modelsByCollection(connection);
  const unmodelled = existing.filter((name) => !models.has(name)).sort();

  const collections = [];
  for (const name of existing.filter((n) => models.has(n)).sort()) {
    const targets = schemaTargets(models.get(name).schema);
    const collection = db.collection(name);
    const summary = { name, docs: 0, rootIds: 0, ids: 0, dates: 0, upperHex: [], otherStringIds: 0, conflicts: [], plan: [] };
    for await (const original of collection.find({})) {
      summary.docs += 1;
      const converted = convertDocument(original, targets, { dates });
      summary.upperHex.push(...converted.upperHex.map((label) => `${String(original._id)} ${label}`));
      if (converted.otherStringId) summary.otherStringIds += 1;
      if (!converted.changed) continue;
      if (converted.rootId && (await collection.countDocuments({ _id: converted.newId }, { limit: 1 }))) {
        summary.conflicts.push(String(original._id));
        continue;
      }
      summary.rootIds += converted.rootId ? 1 : 0;
      summary.ids += converted.ids;
      summary.dates += converted.dates;
      summary.plan.push({ original, converted: converted.doc, newId: converted.newId, rootId: converted.rootId });
    }
    collections.push(summary);
  }
  return { collections, unmodelled };
};

const canonical = (value) => EJSON.stringify(value, { relaxed: false });
const sameDoc = (a, b) => canonical(a) === canonical(b);
/** A fingerprint of a whole document, kept in the backup so restore can tell whether it changed since. */
const fingerprint = (doc) => crypto.createHash('sha256').update(canonical(doc)).digest('hex');

/** The top-level fields (other than _id) whose value differs between two versions of a document. */
const changedFields = (before, after) =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => key !== '_id' && canonical(before[key]) !== canonical(after[key])
  );

/**
 * An update that writes only `fields` from `to`, and matches only while each of those fields still
 * holds its value in `from`. A concurrent edit to any of them makes it match nothing (fail closed);
 * edits to other fields are kept. Arrays and sub-documents are compared and written whole.
 */
const guardedSet = (id, fields, from, to) => {
  const filter = { _id: id };
  const $set = {};
  for (const field of fields) {
    filter[field] = { $eq: from[field] };
    $set[field] = to[field];
  }
  return { filter, update: { $set } };
};

/**
 * A safe one-line description of a failed database write. Never the message: a duplicate-key
 * message quotes the clashing value (an email, a phone number). Only the code and the index keys.
 */
const describeWriteError = (err) => {
  const keys = Object.keys(err?.keyPattern || {});
  const code = err?.code ?? err?.codeName ?? err?.name ?? 'error';
  return `error ${code}${keys.length ? ` on index (${keys.join(', ')})` : ''}`;
};

const printSummary = (log, { collections, unmodelled }, { dates }) => {
  log('Collection           docs  _ids  refs  dates  upper-hex  conflicts');
  for (const c of collections) {
    log(
      `${c.name.padEnd(20)} ${String(c.docs).padStart(4)}  ${String(c.rootIds).padStart(4)}  ${String(c.ids).padStart(4)}  ${String(c.dates).padStart(5)}  ${String(c.upperHex.length).padStart(9)}  ${String(c.conflicts.length).padStart(9)}`
    );
  }
  if (!dates) log('\nDates were not checked (--no-dates).');
  const upper = collections.flatMap((c) => c.upperHex.map((x) => `${c.name} ${x}`));
  if (upper.length) {
    log('\nUpper-case hex ids (reported only, left unchanged; fix these by hand):');
    upper.forEach((x) => log(`    ${x}`));
  }
  const conflicts = collections.flatMap((c) => c.conflicts.map((id) => `${c.name} ${id}`));
  if (conflicts.length) {
    log('\nString _ids whose ObjectId already exists (both copies left as they are; settle by hand):');
    conflicts.forEach((x) => log(`    ${x}`));
  }
  const other = collections.filter((c) => c.otherStringIds);
  if (other.length) {
    log('\nString _ids that are not ObjectIds (left unchanged):');
    other.forEach((c) => log(`    ${c.name}: ${c.otherStringIds}`));
  }
  if (unmodelled.length) log(`\nCollections no model describes (not checked): ${unmodelled.join(', ')}`);
};

/**
 * Changes one document from `from` to `to`, guarded against concurrent edits.
 * A changed _id needs delete + insert: the deleted document must equal `from`, or it is put back as it was.
 * @returns {Promise<'done' | 'skipped'>}
 */
const swapDocument = async (collection, from, to) => {
  if (canonical(from._id) === canonical(to._id)) {
    const fields = changedFields(from, to);
    const { filter, update } = guardedSet(from._id, fields, from, to);
    const result = await collection.updateOne(filter, update);
    return result.matchedCount === 1 ? 'done' : 'skipped';
  }
  // Unique indexes (sku, slug, code, email) forbid two copies at once: remove first, then insert
  const removed = await collection.findOneAndDelete({ _id: from._id });
  if (!removed) return 'skipped';
  if (!sameDoc(removed, from)) {
    await collection.insertOne(removed);
    return 'skipped';
  }
  try {
    await collection.insertOne(to);
  } catch (err) {
    try {
      await collection.insertOne(from);
    } catch (rollbackErr) {
      err.rollbackFailed = rollbackErr;
    }
    throw err;
  }
  return 'done';
};

const failureLine = (id, err) =>
  err.rollbackFailed
    ? `${id}: ${describeWriteError(err)}; putting it back also failed (${describeWriteError(err.rollbackFailed)}): restore this document from the backup`
    : `${id}: ${describeWriteError(err)}`;

/**
 * Dry run, or with apply: backup, convert, then re-scan to verify.
 * @returns {Promise<{ planned: number, changed: number, skipped: string[], failed: string[],
 *   remaining: number, backupFile: string | null, report: object }>}
 */
const migrate = async (connection, { apply = false, dates = true, backupDir, log = console.log } = {}) => {
  const report = await scan(connection, { dates });
  printSummary(log, report, { dates });
  const work = report.collections.flatMap((c) => c.plan.map((item) => ({ ...item, collection: c.name })));
  const outcome = { planned: work.length, changed: 0, skipped: [], failed: [], remaining: work.length, backupFile: null, report };

  if (!apply || work.length === 0) {
    log(apply ? '\nNothing to change.' : `\nDry run only: ${work.length} documents would change. Re-run with --apply to back up and apply.`);
    return outcome;
  }

  const dbName = connection.db.databaseName;
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const backupFile = path.join(backupDir, `string-ids-${dbName}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const backup = {
    database: dbName,
    createdAt: new Date().toISOString(),
    items: work.map((w) => ({
      collection: w.collection,
      newId: w.newId,
      fields: changedFields(w.original, w.converted),
      written: fingerprint(w.converted),
      original: w.original,
    })),
  };
  fs.writeFileSync(backupFile, EJSON.stringify(backup, { relaxed: false }), { mode: 0o600 });
  outcome.backupFile = backupFile;
  // Awaited, so a caller's async log runs before the first write
  await log(`\n💾 Backup written: ${backupFile} (${work.length} documents; may hold customer data, keep it private)`);

  for (const w of work) {
    const collection = connection.db.collection(w.collection);
    const id = `${w.collection} ${String(w.original._id)}`;
    try {
      const result = await swapDocument(collection, w.original, w.converted);
      if (result === 'done') outcome.changed += 1;
      else outcome.skipped.push(id);
    } catch (err) {
      outcome.failed.push(failureLine(id, err));
    }
  }

  log(`✅ Converted ${outcome.changed} of ${work.length} documents.`);
  if (outcome.skipped.length) {
    log(`⚠️  ${outcome.skipped.length} skipped because the app changed them while this ran; run the script again:`);
    outcome.skipped.forEach((x) => log(`    ${x}`));
  }
  if (outcome.failed.length) {
    log(`❌ ${outcome.failed.length} failed:`);
    outcome.failed.forEach((x) => log(`    ${x}`));
  }

  const after = await scan(connection, { dates });
  outcome.remaining = after.collections.reduce((n, c) => n + c.plan.length, 0);
  log(
    outcome.remaining
      ? `⚠️  Verify: ${outcome.remaining} documents still hold string ids or dates; see the lines above.`
      : '✅ Verified: no convertible string ids or dates remain.'
  );
  return outcome;
};

/**
 * Puts backed-up documents back as they were before the migration, but only those that still hold
 * exactly what the migration wrote. A document changed since is skipped (--force-restore overwrites
 * it); a document deleted since is never recreated.
 * @returns {Promise<{ items: number, restored: number, skipped: string[], failed: string[] }>}
 */
const restore = async (connection, backupFile, { apply = false, force = false, log = console.log } = {}) => {
  const backup = EJSON.parse(fs.readFileSync(backupFile, 'utf8'), { relaxed: false });
  const dbName = connection.db.databaseName;
  if (backup.database !== dbName) throw new Error(`Backup is for "${backup.database}", not "${dbName}". Nothing changed.`);
  const outcome = { items: backup.items.length, restored: 0, skipped: [], failed: [] };
  log(`Restoring ${backup.items.length} documents from ${backupFile}${apply ? '' : ' (dry run: add --apply)'}${force ? ' — FORCE: documents changed since the migration are overwritten' : ''}`);

  for (const item of backup.items) {
    const collection = connection.db.collection(item.collection);
    const id = `${item.collection} ${String(item.original._id)}`;
    try {
      const current = await collection.findOne({ _id: item.newId });
      if (!current) {
        outcome.skipped.push(`${id}: deleted since the migration, not recreated`);
        continue;
      }
      const unchanged = Boolean(item.written) && fingerprint(current) === item.written;
      if (!unchanged && !force) {
        outcome.skipped.push(`${id}: changed since the migration (add --force-restore to overwrite)`);
        continue;
      }
      if (!apply) {
        outcome.restored += 1;
        continue;
      }
      const sameId = canonical(item.newId) === canonical(item.original._id);
      let result;
      if (sameId && !force) {
        // Revert only the fields the migration changed, each still as the migration wrote it
        const { filter, update } = guardedSet(item.newId, item.fields, current, item.original);
        result = (await collection.updateOne(filter, update)).matchedCount === 1 ? 'done' : 'skipped';
      } else if (sameId) {
        result = (await collection.replaceOne({ _id: item.newId }, item.original)).matchedCount === 1 ? 'done' : 'skipped';
      } else {
        result = await swapDocument(collection, current, item.original);
      }
      if (result === 'done') outcome.restored += 1;
      else outcome.skipped.push(`${id}: changed while restoring`);
    } catch (err) {
      outcome.failed.push(failureLine(id, err));
    }
  }
  log(`${apply ? '✅ Restored' : 'Would restore'} ${outcome.restored} of ${backup.items.length} documents.`);
  outcome.skipped.forEach((x) => log(`⚠️  ${x}`));
  outcome.failed.forEach((x) => log(`❌ ${x}`));
  return outcome;
};

const loadModels = () => {
  const dir = path.join(__dirname, '..', 'src', 'models');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) require(path.join(dir, file));
};

const parseArgs = (argv) =>
  Object.fromEntries(
    argv.map((a) => {
      const [k, ...v] = a.replace(/^--/, '').split('=');
      return [k, v.length ? v.join('=') : true];
    })
  );

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const fail = (msg) => {
    console.error(`❌ ${msg}`);
    process.exit(1);
  };
  if (!process.env.MONGODB_URI) fail('Set MONGODB_URI in the environment first.');
  if (!args['confirm-db']) fail('Pass --confirm-db=<database name> (the name this script will connect to).');

  loadModels();
  await mongoose.connect(process.env.MONGODB_URI);
  const dbName = mongoose.connection.db.databaseName;
  if (args['confirm-db'] !== dbName) {
    await mongoose.disconnect();
    fail(`--confirm-db=${args['confirm-db']} does not match the connected database "${dbName}". Nothing changed.`);
  }
  const apply = args.apply === true;
  console.log(`Connected to database "${dbName}" on cluster ${mongoose.connection.host} — ${apply ? 'APPLY mode' : 'dry run (add --apply to change data)'}\n`);

  if (args.restore) {
    const outcome = await restore(mongoose.connection, path.resolve(String(args.restore)), { apply, force: args['force-restore'] === true });
    await mongoose.disconnect();
    if (outcome.failed.length || outcome.skipped.length) process.exit(1);
    return;
  }

  const backupDir = path.join(__dirname, '..', 'backups');
  const outcome = await migrate(mongoose.connection, { apply, dates: args['no-dates'] !== true, backupDir });
  if (outcome.backupFile) {
    console.log(`To undo: node scripts/migrate-string-ids.js --confirm-db=${dbName} --restore=${path.relative(path.join(__dirname, '..'), outcome.backupFile)} --apply`);
  }
  await mongoose.disconnect();
  if (outcome.failed.length || (apply && outcome.remaining)) process.exit(1);
}

if (require.main === module) {
  main().catch(async (err) => {
    console.error('❌', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
}

module.exports = { schemaTargets, convertDocument, isIsoDateString, describeWriteError, scan, migrate, restore };
