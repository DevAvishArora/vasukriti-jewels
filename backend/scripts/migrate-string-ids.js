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
 *   - A document edited by the app while the script runs is skipped (its updatedAt moved on);
 *     run the script again to pick it up.
 *   - --restore=<backup file> puts every backed-up document back as it was.
 *
 * Usage (MONGODB_URI comes from the environment, never from this file):
 *   node scripts/migrate-string-ids.js --confirm-db=vasukriti                       # dry run
 *   node scripts/migrate-string-ids.js --confirm-db=vasukriti --apply               # backup + apply
 *   node scripts/migrate-string-ids.js --confirm-db=vasukriti --no-dates --apply    # ids only
 *   node scripts/migrate-string-ids.js --confirm-db=vasukriti --restore=backups/<file>.json --apply
 */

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

/** The filter that matches a document only while it is still as we read it. */
const unchangedFilter = (original) => {
  const filter = { _id: original._id };
  if (Object.prototype.hasOwnProperty.call(original, 'updatedAt')) filter.updatedAt = original.updatedAt;
  return filter;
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
 * Dry run, or with apply: backup, convert, then re-scan to verify.
 * @returns {Promise<{ planned: number, changed: number, skipped: object[], failed: object[],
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
    items: work.map((w) => ({ collection: w.collection, newId: w.newId, original: w.original })),
  };
  fs.writeFileSync(backupFile, EJSON.stringify(backup, { relaxed: false }), { mode: 0o600 });
  outcome.backupFile = backupFile;
  // Awaited, so a caller's async log runs before the first write
  await log(`\n💾 Backup written: ${backupFile} (${work.length} documents; may hold customer data, keep it private)`);

  for (const w of work) {
    const collection = connection.db.collection(w.collection);
    const id = `${w.collection} ${String(w.original._id)}`;
    try {
      if (w.rootId) {
        // Unique indexes (sku, slug, code) forbid two copies at once: remove first, re-insert, put back on failure
        const removed = await collection.deleteOne(unchangedFilter(w.original));
        if (removed.deletedCount === 0) {
          outcome.skipped.push(id);
          continue;
        }
        try {
          await collection.insertOne(w.converted);
        } catch (err) {
          await collection.insertOne(w.original);
          throw err;
        }
      } else {
        const replaced = await collection.replaceOne(unchangedFilter(w.original), w.converted);
        if (replaced.matchedCount === 0) {
          outcome.skipped.push(id);
          continue;
        }
      }
      outcome.changed += 1;
    } catch (err) {
      outcome.failed.push({ id, error: err.message });
    }
  }

  log(`✅ Converted ${outcome.changed} of ${work.length} documents.`);
  if (outcome.skipped.length) {
    log(`⚠️  ${outcome.skipped.length} skipped because the app changed them while this ran; run the script again:`);
    outcome.skipped.forEach((x) => log(`    ${x}`));
  }
  if (outcome.failed.length) {
    log(`❌ ${outcome.failed.length} failed and were left as they were:`);
    outcome.failed.forEach((x) => log(`    ${x.id}: ${x.error}`));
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
 * Puts every document of a backup back as it was before the migration.
 * @returns {Promise<{ items: number, restored: number, failed: object[] }>}
 */
const restore = async (connection, backupFile, { apply = false, log = console.log } = {}) => {
  const backup = EJSON.parse(fs.readFileSync(backupFile, 'utf8'), { relaxed: false });
  const dbName = connection.db.databaseName;
  if (backup.database !== dbName) throw new Error(`Backup is for "${backup.database}", not "${dbName}". Nothing changed.`);
  const outcome = { items: backup.items.length, restored: 0, failed: [] };
  log(`Restoring ${backup.items.length} documents from ${backupFile}${apply ? '' : ' (dry run: add --apply)'}`);
  if (!apply) return outcome;

  for (const item of backup.items) {
    const collection = connection.db.collection(item.collection);
    try {
      await collection.deleteOne({ _id: item.newId });
      await collection.deleteOne({ _id: item.original._id });
      await collection.insertOne(item.original);
      outcome.restored += 1;
    } catch (err) {
      outcome.failed.push({ id: `${item.collection} ${String(item.original._id)}`, error: err.message });
    }
  }
  log(`✅ Restored ${outcome.restored} of ${backup.items.length} documents.`);
  outcome.failed.forEach((x) => log(`❌ ${x.id}: ${x.error}`));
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
    const outcome = await restore(mongoose.connection, path.resolve(String(args.restore)), { apply });
    await mongoose.disconnect();
    if (outcome.failed.length) process.exit(1);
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

module.exports = { schemaTargets, convertDocument, isIsoDateString, scan, migrate, restore };
