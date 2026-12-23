/**
 * Repair product → category links.
 *
 * Every product currently points at a category id that does not exist, so
 * category pages, filters and "related products" are empty. This script
 * re-links each product to an existing category by matching its name.
 *
 * Safe by default:
 *   - Dry run unless --apply is given: prints what it would change.
 *   - Refuses to run unless --confirm-db=<name> equals the connected database's name.
 *   - Before applying, writes a backup of every product's current category to
 *     backups/product-categories-<db>-<timestamp>.json.
 *   - --restore=<backup file> puts the backed-up category values back.
 *
 * Usage (MONGODB_URI comes from the environment, never from this file):
 *   node scripts/repair-product-categories.js --confirm-db=vasukriti            # dry run
 *   node scripts/repair-product-categories.js --confirm-db=vasukriti --apply    # backup + apply
 *   node scripts/repair-product-categories.js --confirm-db=vasukriti --restore=backups/<file>.json --apply
 */

const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

// First matching rule wins. Patterns are tested against the product name.
const RULES = [
  { pattern: /bangle/i, category: 'Bangle Bracelets' },
  { pattern: /earring|hoops?\b|studs?\b|jhumka/i, category: 'Earrings' },
  { pattern: /necklace|pendant|chain/i, category: 'Necklace' },
  { pattern: /\bring\b/i, category: 'Rings' },
  { pattern: /bracelet/i, category: 'Bracelets' },
];

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.length ? v.join('=') : true];
  })
);

const fail = (msg) => {
  console.error(`❌ ${msg}`);
  process.exit(1);
};

async function main() {
  if (!process.env.MONGODB_URI) fail('Set MONGODB_URI in the environment first.');
  if (!args['confirm-db']) fail('Pass --confirm-db=<database name> (the name this script will connect to).');

  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  const dbName = db.databaseName;
  if (args['confirm-db'] !== dbName) {
    await mongoose.disconnect();
    fail(`--confirm-db=${args['confirm-db']} does not match the connected database "${dbName}". Nothing changed.`);
  }
  const apply = args.apply === true;
  console.log(`Connected to database "${dbName}" on cluster ${mongoose.connection.host} — ${apply ? 'APPLY mode' : 'dry run (add --apply to change data)'}\n`);

  const products = db.collection('products');
  const categories = db.collection('categories');

  if (args.restore) {
    const backup = JSON.parse(fs.readFileSync(path.resolve(args.restore), 'utf8'));
    if (backup.database !== dbName) fail(`Backup is for "${backup.database}", not "${dbName}".`);
    console.log(`Restoring ${backup.items.length} products from ${args.restore}`);
    if (apply) {
      for (const it of backup.items) {
        await products.updateOne(
          { _id: new mongoose.Types.ObjectId(it._id) },
          { $set: { category: it.category ? new mongoose.Types.ObjectId(it.category) : null } }
        );
      }
      console.log('✅ Restored.');
    }
    return mongoose.disconnect();
  }

  const cats = await categories.find({}, { projection: { name: 1, isActive: 1 } }).toArray();
  const byName = new Map(cats.map((c) => [c.name.toLowerCase(), c]));
  const catIds = new Set(cats.map((c) => String(c._id)));

  const all = await products.find({}, { projection: { name: 1, category: 1 } }).toArray();
  const plan = [];
  const unmatched = [];
  for (const p of all) {
    const linked = p.category && catIds.has(String(p.category));
    if (linked) continue;
    const rule = RULES.find((r) => r.pattern.test(p.name));
    const target = rule && byName.get(rule.category.toLowerCase());
    if (!target) {
      unmatched.push(p.name);
      continue;
    }
    plan.push({ _id: p._id, name: p.name, from: p.category ? String(p.category) : null, to: target._id, toName: target.name });
  }

  console.log(`Products: ${all.length} · already linked: ${all.length - plan.length - unmatched.length} · to re-link: ${plan.length} · no rule matched: ${unmatched.length}\n`);
  const counts = plan.reduce((m, x) => ((m[x.toName] = (m[x.toName] || 0) + 1), m), {});
  Object.entries(counts).forEach(([k, v]) => console.log(`  → ${k}: ${v}`));
  plan.forEach((x) => console.log(`    ${x.name}  →  ${x.toName}`));
  if (unmatched.length) {
    console.log('\nNo rule matched (left unchanged; set these in the admin panel):');
    unmatched.forEach((n) => console.log(`    ${n}`));
  }

  if (!apply || plan.length === 0) {
    console.log(apply ? '\nNothing to change.' : '\nDry run only. Re-run with --apply to back up and apply.');
    return mongoose.disconnect();
  }

  const dir = path.join(__dirname, '..', 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `product-categories-${dbName}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify({ database: dbName, items: plan.map((x) => ({ _id: String(x._id), category: x.from })) }, null, 2));
  console.log(`\n💾 Backup written: ${file}`);

  let changed = 0;
  for (const x of plan) {
    const r = await products.updateOne({ _id: x._id }, { $set: { category: x.to } });
    changed += r.modifiedCount;
  }
  console.log(`✅ Re-linked ${changed} of ${plan.length} products.`);

  // Verify: every re-linked product now points at an existing category
  const after = await products.find({ _id: { $in: plan.map((x) => x._id) } }, { projection: { category: 1 } }).toArray();
  const bad = after.filter((p) => !catIds.has(String(p.category)));
  console.log(bad.length ? `⚠️  ${bad.length} products still unlinked — check the output above.` : '✅ Verified: all re-linked products point at existing categories.');
  console.log(`To undo: node scripts/repair-product-categories.js --confirm-db=${dbName} --restore=${path.relative(path.join(__dirname, '..'), file)} --apply`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('❌', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
