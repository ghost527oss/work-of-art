// Finds recipe trigger texts that are too weak. Not part of the app or the tests; run it by hand.
// Usage: node scripts/auditRecipeTriggers.mjs [packs-folder] [clean-code-folder]
//   packs-folder      default: src/skillbook/library/packs
//   clean-code-folder optional: a folder of code that has NO bugs (a sample project). A trigger text found in many clean files is noise.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const packsDir = process.argv[2] ?? 'src/skillbook/library/packs';
const cleanDir = process.argv[3];
const BARE = /^(?:<\/?|\/)?[A-Za-z0-9_-]+>?$/;

const entries = readdirSync(packsDir).filter((f) => f.endsWith('.json') && f !== 'index.json')
  .flatMap((f) => JSON.parse(readFileSync(join(packsDir, f), 'utf8')).entries.map((e) => ({ ...e, file: f })));

const files = [];
const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (n === 'node_modules' || n.startsWith('.')) continue; statSync(p).isDirectory() ? walk(p) : ['.html', '.css', '.js', '.jsx', '.ts', '.tsx', '.py'].includes(extname(p)) && files.push({ ext: extname(p), text: readFileSync(p, 'utf8') }); } };
if (cleanDir) walk(cleanDir);

const byText = new Map();
for (const e of entries) for (const p of e.triggers.patterns) { const m = byText.get(p) ?? []; m.push(e.id); byText.set(p, m); }

const rows = [];
for (const [text, ids] of byText) {
  const reasons = [];
  if (text.length < 6 && BARE.test(text)) reasons.push('bare short word or tag');
  if (ids.length >= 3) reasons.push(`used by ${ids.length} recipes`);
  // Clean code that has no bugs should not trigger a bug recipe: flag a text found in at least half of the clean files of one type (2 or more files).
  for (const ext of new Set(files.map((f) => f.ext))) {
    const same = files.filter((f) => f.ext === ext);
    const hit = same.filter((f) => f.text.includes(text)).length;
    if (same.length >= 2 && hit >= 2 && hit / same.length >= 0.5) reasons.push(`found in ${hit} of ${same.length} clean ${ext} files`);
  }
  if (reasons.length) rows.push({ text, reasons, ids });
}
// A recipe whose every pattern is weak, and that has no keyword or skill tie, can only fire on noise.
const weak = new Set(rows.map((r) => r.text));
const hopeless = entries.filter((e) => e.triggers.skillIds.length === 0 && e.triggers.patterns.length > 0 && e.triggers.patterns.every((p) => weak.has(p)));

console.log(`recipes: ${entries.length}, distinct trigger texts: ${byText.size}, weak trigger texts: ${rows.length}`);
for (const r of rows.sort((a, b) => b.ids.length - a.ids.length).slice(0, 60)) console.log(`  ${JSON.stringify(r.text)}  <- ${r.reasons.join('; ')}`);
console.log(`recipes whose every trigger text is weak: ${hopeless.length}`);
for (const e of hopeless.slice(0, 20)) console.log(`  ${e.id}`);
if (cleanDir) console.log(`(clean corpus: ${files.length} files)`);
