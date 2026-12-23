/**
 * CI lint gate: fails when ESLint reports more errors than lint-baseline.json allows.
 *
 * The codebase carried 89 lint errors (mostly React Compiler rules) when CI started enforcing
 * lint. New code must not add any: the run fails if the error count rises above the baseline.
 * When you fix errors, lower the baseline in the same commit (the gate tells you the new number).
 * Warnings never fail the gate.
 *
 * Usage: node scripts/lint-gate.mjs
 */
import { readFileSync } from 'node:fs';
import { ESLint } from 'eslint';

const baselineFile = new URL('../lint-baseline.json', import.meta.url);
const { maxErrors } = JSON.parse(readFileSync(baselineFile, 'utf8'));

const eslint = new ESLint();
const results = await eslint.lintFiles(['.']);
const errors = results.reduce((sum, r) => sum + r.errorCount, 0);
const warnings = results.reduce((sum, r) => sum + r.warningCount, 0);

if (errors > maxErrors) {
  const formatter = await eslint.loadFormatter('stylish');
  const withErrors = results
    .filter((r) => r.errorCount > 0)
    .map((r) => ({ ...r, messages: r.messages.filter((m) => m.severity === 2), warningCount: 0 }));
  process.stdout.write(await formatter.format(withErrors));
  process.stderr.write(`\nLint gate FAILED: ${errors} errors, the baseline allows ${maxErrors}. Fix the new errors above.\n`);
  process.exit(1);
}

process.stdout.write(`Lint gate passed: ${errors} errors (baseline ${maxErrors}), ${warnings} warnings.\n`);
if (errors < maxErrors) {
  process.stdout.write(`You removed ${maxErrors - errors} error(s): set "maxErrors": ${errors} in lint-baseline.json.\n`);
}
