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
 *     only the converted fields, each only while it still holds the value that was read. A new _id
 *     needs delete + insert: the delete matches only while every field is as read, and both run in
 *     one transaction (Atlas clusters are replica sets), so a failed insert leaves the document as it
 *     was. On a server without transactions the removed document is put back (one retry), and if
 *     that fails too it is written to the journal for restore to recreate.
 *   - Every write is journalled next to the backup (<backup>.journal.jsonl, mode 600):
 *     started, done, rolled-back or rollback-failed. Anything skipped is listed; run again to pick it up.
 *   - Failed writes are logged as an error code and index name only, never the database's message
 *     (a duplicate-key message quotes customer values such as emails).
 *   - --restore=<backup file> puts back each document that still holds exactly what the migration
 *     wrote. Documents changed since are skipped unless --force-restore is given. A document missing
 *     under its new id is recreated only if the journal shows the migration lost it (rollback-failed).
 *     A journal that stops at 'started' for a transactional or same-_id write means the write committed
 *     whole or did nothing, so the document is not recreated. For a non-transactional _id swap stopped
 *     at 'started' the journal cannot tell: restore lists it, and recreates it only when named in
 *     --recreate=<collection>:<id>[,...]. A recreate is journalled, so a later restore skips it.
 *
 * Usage (MONGODB_URI comes from the environment, never from this file):
 *   node scripts/migrate-string-ids.js --confirm-db=vasukriti                       # dry run
 *   node scripts/migrate-string-ids.js --confirm-db=vasukriti --apply               # backup + apply
 *   node scripts/migrate-string-ids.js --confirm-db=vasukriti --no-dates --apply    # ids only
 *   node scripts/migrate-string-ids.js --confirm-db=vasukriti --restore=backups/<file>.json --apply
 *   node scripts/migrate-string-ids.js --confirm-db=vasukriti --restore=backups/<file>.json --force-restore --apply
 *   node scripts/migrate-string-ids.js --confirm-db=vasukriti --restore=backups/<file>.json --recreate=products:<id> --apply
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

/** Whether the server can run multi-document transactions (a replica set or mongos, as every Atlas cluster is). */
const supportsTransactions = async (connection) => {
  const hello = await connection.db.admin().command({ hello: 1 });
  return Boolean(hello.setName) || hello.msg === 'isdbgrid';
};

/** A filter that matches the document only while every top-level field still holds its scanned value. */
const scannedFilter = (from) => {
  const filter = { _id: from._id };
  for (const key of Object.keys(from)) if (key !== '_id') filter[key] = { $eq: from[key] };
  return filter;
};

/** insertOne with one retry, for the put-back paths where a failure would lose the document. */
const insertWithRetry = async (collection, doc) => {
  try {
    await collection.insertOne(doc);
  } catch {
    await collection.insertOne(doc);
  }
};

const SKIP = Symbol('skip');

/**
 * Changes one document from `from` to `to`, guarded against concurrent edits.
 * Same _id: a $set of the changed fields, each conditioned on its scanned value.
 * New _id: delete (guarded by every scanned field) + insert, inside a transaction when the server
 * has them, so a failed insert leaves the document as it was. Without transactions: the removed
 * document is put back (one retry) and, if that fails too, the error carries it as `lostDocument`.
 * @returns {Promise<'done' | 'skipped'>} throws on a failed write, with `rollbackFailed` set if the
 *   document could not be put back
 */
const swapDocument = async (collection, from, to, { session } = {}) => {
  if (canonical(from._id) === canonical(to._id)) {
    const { filter, update } = guardedSet(from._id, changedFields(from, to), from, to);
    const result = await collection.updateOne(filter, update);
    return result.matchedCount === 1 ? 'done' : 'skipped';
  }

  if (session) {
    let result = 'done';
    try {
      await session.withTransaction(async () => {
        result = 'done';
        const removed = await collection.findOneAndDelete(scannedFilter(from), { session });
        if (!removed) {
          result = 'skipped';
          return;
        }
        // A field the scan did not see was added meanwhile: abort, which puts the document back
        if (!sameDoc(removed, from)) throw SKIP;
        await collection.insertOne(to, { session });
      });
    } catch (err) {
      if (err === SKIP) return 'skipped';
      throw err;
    }
    return result;
  }

  // No transactions (a standalone server): remove, insert, put back on failure
  const removed = await collection.findOneAndDelete(scannedFilter(from));
  if (!removed) return 'skipped';
  const putBack = async (err) => {
    try {
      await insertWithRetry(collection, removed);
    } catch (rollbackErr) {
      err.rollbackFailed = rollbackErr;
      err.lostDocument = removed;
    }
    return err;
  };
  if (!sameDoc(removed, from)) {
    const err = await putBack(Object.assign(new Error('changed meanwhile'), { code: 'changed-meanwhile' }));
    if (err.rollbackFailed) throw err;
    return 'skipped';
  }
  try {
    await collection.insertOne(to);
  } catch (err) {
    throw await putBack(err);
  }
  return 'done';
};

/** Appends one EJSON line to a mode-600 journal file. */
const appendJournal = (file, entry) => {
  fs.appendFileSync(file, `${EJSON.stringify(entry, { relaxed: false })}\n`, { mode: 0o600 });
};

/**
 * Each backup item's journal, by index: its last entry, its 'started' entry (which says whether the
 * write was transactional and whether the _id changed) and the document a failed put-back saved.
 * Empty when there is no journal.
 */
const readJournal = (file) => {
  const items = new Map();
  if (!fs.existsSync(file)) return items;
  for (const line of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
    const entry = EJSON.parse(line, { relaxed: false });
    // Canonical EJSON reads the index back as an Int32: key by its number value
    const index = Number(entry.item);
    const record = items.get(index) || {};
    record.last = entry;
    if (entry.state === 'started') record.started = entry;
    if (entry.removed) record.removed = entry.removed;
    items.set(index, record);
  }
  return items;
};

const journalFileFor = (backupFile) => backupFile.replace(/\.json$/, '') + '.journal.jsonl';

/**
 * Dry run, or with apply: backup, convert, then re-scan to verify.
 * Every write is journalled next to the backup (started, done, rolled-back, rollback-failed),
 * so restore can tell the migration's own losses from documents the app deleted later.
 * @returns {Promise<{ planned: number, changed: number, skipped: string[], failed: string[],
 *   remaining: number, backupFile: string | null, journalFile: string | null, transactions: boolean, report: object }>}
 */
const migrate = async (connection, { apply = false, dates = true, backupDir, log = console.log } = {}) => {
  const report = await scan(connection, { dates });
  printSummary(log, report, { dates });
  const work = report.collections.flatMap((c) => c.plan.map((item) => ({ ...item, collection: c.name })));
  const outcome = { planned: work.length, changed: 0, skipped: [], failed: [], remaining: work.length, backupFile: null, journalFile: null, transactions: false, report };

  if (!apply || work.length === 0) {
    log(apply ? '\nNothing to change.' : `\nDry run only: ${work.length} documents would change. Re-run with --apply to back up and apply.`);
    return outcome;
  }

  const dbName = connection.db.databaseName;
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const backupFile = path.join(backupDir, `string-ids-${dbName}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const journalFile = journalFileFor(backupFile);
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
  outcome.journalFile = journalFile;
  outcome.transactions = await supportsTransactions(connection);
  const restoreCommand = `node scripts/migrate-string-ids.js --confirm-db=${dbName} --restore=${backupFile} --apply`;
  // Awaited, so a caller's async log runs before the first write
  await log(`\n💾 Backup written: ${backupFile} (${work.length} documents; may hold customer data, keep it private)`);
  if (!outcome.transactions) log('⚠️  This server has no transactions: _id changes use delete + insert with put-back, journalled.');

  const session = outcome.transactions ? connection.getClient().startSession() : undefined;
  try {
    for (const [index, w] of work.entries()) {
      const collection = connection.db.collection(w.collection);
      const id = `${w.collection} ${String(w.original._id)}`;
      appendJournal(journalFile, { item: index, state: 'started', at: new Date(), idChanged: w.rootId, transactional: Boolean(session) && w.rootId });
      try {
        const result = await swapDocument(collection, w.original, w.converted, { session });
        appendJournal(journalFile, { item: index, state: result === 'done' ? 'done' : 'rolled-back', at: new Date() });
        if (result === 'done') outcome.changed += 1;
        else outcome.skipped.push(id);
      } catch (err) {
        if (err.rollbackFailed) {
          appendJournal(journalFile, { item: index, state: 'rollback-failed', at: new Date(), removed: err.lostDocument });
          outcome.failed.push(
            `${id}: ${describeWriteError(err)}; putting it back also failed (${describeWriteError(err.rollbackFailed)}). ` +
              `The document is saved in ${journalFile}; recover it with: ${restoreCommand}`
          );
        } else {
          appendJournal(journalFile, { item: index, state: 'rolled-back', at: new Date() });
          outcome.failed.push(`${id}: ${describeWriteError(err)} (left as it was)`);
        }
      }
    }
  } finally {
    await session?.endSession();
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
 * Whether a document missing under its new id may be recreated, from its journal.
 * @returns {null | { message: string, ambiguous?: boolean }} null to recreate, else why not
 */
const missingVerdict = ({ last, started }, explicitlyAsked) => {
  const state = last?.state;
  if (state === 'rollback-failed') return null;
  if (state === 'recreated') return { message: 'already recreated by an earlier restore' };
  if (state === 'rolled-back') return { message: 'not changed by the migration' };
  if (state !== 'started') return { message: 'deleted since the migration, not recreated' };
  // The journal stops at 'started': the process stopped mid-write
  if (started.idChanged === false || started.transactional === true) {
    return { message: 'interrupted, but that write either committed whole or changed nothing, so it was deleted since; not recreated' };
  }
  if (explicitlyAsked) return null;
  return { message: 'ambiguous: interrupted between delete and insert, or deleted since; recreate only with --recreate', ambiguous: true };
};

/**
 * Puts backed-up documents back as they were before the migration, but only those that still hold
 * exactly what the migration wrote. A document changed since is skipped (--force-restore overwrites
 * it). A document missing under its new id is recreated only when the journal shows the migration
 * itself lost it (rollback-failed), or, for a non-transactional _id swap the journal leaves at
 * 'started', when named in `recreate` ("collection:id"). One the app deleted after the migration is
 * not. Each recreate is journalled as 'recreated', so a later restore skips it.
 * @returns {Promise<{ items: number, restored: number, recreated: number, ambiguous: string[],
 *   skipped: string[], failed: string[] }>}
 */
const restore = async (connection, backupFile, { apply = false, force = false, recreate = [], log = console.log } = {}) => {
  const backup = EJSON.parse(fs.readFileSync(backupFile, 'utf8'), { relaxed: false });
  const dbName = connection.db.databaseName;
  if (backup.database !== dbName) throw new Error(`Backup is for "${backup.database}", not "${dbName}". Nothing changed.`);
  const journalFile = journalFileFor(backupFile);
  const journal = readJournal(journalFile);
  const recreateKeys = new Set(recreate);
  const outcome = { items: backup.items.length, restored: 0, recreated: 0, ambiguous: [], skipped: [], failed: [] };
  log(`Restoring ${backup.items.length} documents from ${backupFile}${apply ? '' : ' (dry run: add --apply)'}${force ? ' — FORCE: documents changed since the migration are overwritten' : ''}`);
  const session = apply && (await supportsTransactions(connection)) ? connection.getClient().startSession() : undefined;

  try {
    for (const [index, item] of backup.items.entries()) {
      const collection = connection.db.collection(item.collection);
      const id = `${item.collection} ${String(item.original._id)}`;
      const entry = journal.get(index) || {};
      try {
        const current = await collection.findOne({ _id: item.newId });
        if (!current) {
          const why = missingVerdict(entry, recreateKeys.has(`${item.collection}:${String(item.original._id)}`));
          if (why) {
            if (why.ambiguous) outcome.ambiguous.push(`${item.collection}:${String(item.original._id)}`);
            outcome.skipped.push(`${id}: ${why.message}`);
            continue;
          }
          if (await collection.findOne({ _id: item.original._id }, { projection: { _id: 1 } })) {
            outcome.skipped.push(`${id}: still present under its original id, nothing to recover`);
            continue;
          }
          // The migration's own loss: put back the newest copy it removed, else the backed-up original
          if (apply) {
            await insertWithRetry(collection, entry.removed || item.original);
            appendJournal(journalFile, { item: index, state: 'recreated', at: new Date() });
          }
          outcome.recreated += 1;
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
          result = await swapDocument(collection, current, item.original, { session });
        }
        if (result === 'done') outcome.restored += 1;
        else outcome.skipped.push(`${id}: changed while restoring`);
      } catch (err) {
        if (err.rollbackFailed) {
          const recoveryFile = journalFileFor(backupFile).replace(/\.journal\.jsonl$/, '.restore-recovery.jsonl');
          appendJournal(recoveryFile, { item: index, state: 'rollback-failed', at: new Date(), removed: err.lostDocument });
          outcome.failed.push(`${id}: ${describeWriteError(err)}; putting it back also failed. The document is saved in ${recoveryFile}`);
        } else {
          outcome.failed.push(`${id}: ${describeWriteError(err)}`);
        }
      }
    }
  } finally {
    await session?.endSession();
  }
  log(`${apply ? '✅ Restored' : 'Would restore'} ${outcome.restored} and ${apply ? 'recreated' : 'recreate'} ${outcome.recreated} of ${backup.items.length} documents.`);
  outcome.skipped.forEach((x) => log(`⚠️  ${x}`));
  outcome.failed.forEach((x) => log(`❌ ${x}`));
  if (outcome.ambiguous.length) {
    log('\nThese may have been lost by an interrupted migration, or deleted by the app afterwards; the journal cannot tell.');
    log('Check each in the admin panel. To recreate the ones that should exist, run restore again with:');
    log(`    --recreate=${outcome.ambiguous.join(',')}`);
  }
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
    const recreate = typeof args.recreate === 'string' ? args.recreate.split(',').map((x) => x.trim()).filter(Boolean) : [];
    const outcome = await restore(mongoose.connection, path.resolve(String(args.restore)), { apply, force: args['force-restore'] === true, recreate });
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
