// Finds recipe trigger texts that would match correct code. Not part of the app or of `npm test`; run it by hand after editing recipes.
// Usage: node scripts/auditRecipeTriggers.mjs [packs-folder] [clean-code-folder]
//   packs-folder       default: src/skillbook/library/packs
//   clean-code-folder  optional: a folder of WORKING code (any mix of .html .css .js .jsx .ts .tsx .py). A trigger text found in 2 or
//                      more files of the recipe's own language there describes a feature, not the bug.
// Exit code: 0 when nothing is flagged, 1 when something is (so it can be used as a check). See RECIPE_TRIGGER_RULES.md.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const packsDir = process.argv[2] ?? 'src/skillbook/library/packs';
const cleanDir = process.argv[3];

const BARE = /^(?:<\/?|\/)?[A-Za-z0-9_-]+>?$/;
const EVERY_PAGE = new Set(['<html>', '<head>', '<body>', '<title>', '<script', '<link', '<meta', '<div>', '<p>', '<a>', '<img>', '<form>', '<span>', '<input', '<main>', '<!DOCTYPE html>']);
// Texts that ARE the mistake: working code sometimes uses them on purpose, so a few hits are expected (see RECIPE_TRIGGER_RULES.md).
const KEEP = new Set(['innerHTML = ', '=[]):', '={}):', 'eval(', 'shell=True', 'except:', 'debug=True', 'execute(f"', 'Invalid hook call', 'Rules of Hooks', 'is not JSON serializable']);
const EXT = { '.html': 'html', '.htm': 'html', '.css': 'css', '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript', '.jsx': 'javascript', '.ts': 'javascript', '.tsx': 'javascript', '.py': 'python' };

const entries = readdirSync(packsDir).filter((f) => f.endsWith('.json'))
  .flatMap((f) => JSON.parse(readFileSync(join(packsDir, f), 'utf8')).entries);

const byLang = { html: [], css: [], javascript: [], python: [] };
const walk = (d) => {
  for (const n of readdirSync(d)) {
    if (n === 'node_modules' || n.startsWith('.')) continue;
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (EXT[extname(p)]) byLang[EXT[extname(p)]].push(readFileSync(p, 'utf8'));
  }
};
if (cleanDir) walk(cleanDir);

const flagged = [];
for (const e of entries) {
  for (const text of e.triggers.patterns) {
    const reasons = [];
    if (EVERY_PAGE.has(text)) reasons.push('a tag every page has');
    if (text.length < 6 && BARE.test(text)) reasons.push('bare short word or tag');
    if (cleanDir && !KEEP.has(text)) {
      const files = e.languages.flatMap((l) => byLang[l]);
      const hit = files.filter((c) => c.includes(text)).length;
      if (hit >= 2) reasons.push(`found in ${hit} of ${files.length} working ${e.languages.join('/')} files`);
    }
    if (reasons.length) flagged.push({ id: e.id, text, reasons });
  }
}
const noTrigger = entries.filter((e) => e.triggers.skillIds.length + e.triggers.keywords.length + e.triggers.patterns.length === 0);

console.log(`recipes: ${entries.length}, trigger texts: ${entries.reduce((n, e) => n + e.triggers.patterns.length, 0)}, flagged: ${flagged.length}, recipes with no trigger: ${noTrigger.length}`);
if (cleanDir) console.log(`working code: ${Object.entries(byLang).map(([l, v]) => `${l} ${v.length}`).join(', ')} files`);
for (const f of flagged.slice(0, 80)) console.log(`  ${JSON.stringify(f.text)}  ${f.id}  <- ${f.reasons.join('; ')}`);
for (const e of noTrigger) console.log(`  no trigger: ${e.id}`);
process.exitCode = flagged.length + noTrigger.length > 0 ? 1 : 0;
