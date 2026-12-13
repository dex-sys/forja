#!/usr/bin/env node
// Regenerates docs/design-system/tokens.css (used by the HTML mockups) with the same generator
// as the app, and prints the contrast report. Node 24 runs the TypeScript module directly.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildTokensCss, contrastReport } from '../src/shared/design-tokens.ts';

const dir = fileURLToPath(new URL('../../docs/design-system/', import.meta.url));
const tokens = JSON.parse(readFileSync(`${dir}tokens.json`, 'utf8'));

const report = contrastReport(tokens);
for (const r of report) {
  const mark = r.ok ? 'ok  ' : 'FAIL';
  console.log(`${mark} ${r.ratio.toFixed(2).padStart(5)}:1 (min ${r.min}) ${r.fg} on ${r.bg} [${r.role}]`);
}
const failing = report.filter((r) => !r.ok).length;
console.log(`\n${report.length - failing}/${report.length} pairs pass.`);
writeFileSync(`${dir}tokens.css`, buildTokensCss(tokens));
console.log('docs/design-system/tokens.css written.');
process.exit(failing ? 1 : 0);
