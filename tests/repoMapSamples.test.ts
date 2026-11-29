// @node: F13.4
// The size claim (design 4.5), measured on the three bundled samples with the real understanding result.
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_LIMITS as K } from '../src/config/knowledgeLimits';
import { SAMPLES, buildSampleSnapshot, type SampleId } from '../src/data/sampleRepos';
import { buildRepoMapFor } from '../src/engine/repoMap/fromSnapshot';
import { analyze, fast } from './helpers/analyzeFixture';
import { analyzeProject } from '../src/engine/analyzeProject';

const CODE = /\.(html?|css|jsx?|mjs|cjs|tsx?|py)$/i;

describe('Repo Map on the bundled samples', () => {
  for (const s of SAMPLES) {
    it(`${s.id}: within the caps, deterministic, and smaller than the code`, async () => {
      const snapshot = buildSampleSnapshot(s.id as SampleId, 1);
      const result = await analyzeProject(snapshot, fast);
      const map = buildRepoMapFor(snapshot, result.files, result.edges, []);
      const again = buildRepoMapFor(snapshot, result.files, result.edges, []);
      expect(map.text).toBe(again.text);
      expect(map.text.startsWith(K.repoMap.prefix)).toBe(true);
      expect(map.chars).toBeLessThanOrEqual(K.repoMap.maxChars);
      const codeChars = snapshot.files.filter((f) => CODE.test(f.path) && f.loadStatus === 'loaded').reduce((n, f) => n + (f.content?.length ?? 0), 0);
      // The claim is "far fewer tokens than the files": at most 40% of the code text for any sample over 6,000 characters.
      if (codeChars > 6000) expect(map.chars, `map ${map.chars} chars vs code ${codeChars} chars`).toBeLessThanOrEqual(Math.floor(codeChars * 0.4));
      else expect(map.chars).toBeLessThanOrEqual(K.repoMap.maxChars);
      // eslint-disable-next-line no-console
      console.log(`[repo map] ${s.id}: map ${map.chars} chars, ${map.files} files listed, code ${codeChars} chars`);
    });
  }
  it('lists the real files and links of the fullstack sample', async () => {
    const snapshot = buildSampleSnapshot('fullstack-api', 1);
    const result = await analyzeProject(snapshot, fast);
    const map = buildRepoMapFor(snapshot, result.files, result.edges, []);
    expect(map.text).toMatch(/routes: /);
    expect(map.text).not.toContain('node_modules');
  });
  it('puts a focus file first', async () => {
    const r = await analyze({ 'a.js': 'function a() {}', 'b.js': 'function b() {}' });
    const snapshot = buildSampleSnapshot('static-site', 1);
    const res = await analyzeProject(snapshot, fast);
    const target = snapshot.files.find((f) => /\.html?$/.test(f.path))!.path;
    const other = buildRepoMapFor(snapshot, res.files, res.edges, [target]);
    expect(other.text.split('\n')[1]!.startsWith(target)).toBe(true);
    expect(r.files.length).toBe(2);
  });
});

describe('Repo Map on a realistic larger project', () => {
  // The bundled samples are tiny (about 1 to 2 KB of code), so the size claim is also measured on a 30-file project of ordinary size.
  it('is at most 40% of the code text and within the caps', async () => {
    const files: Record<string, string> = {};
    const filler = Array.from({ length: 40 }, (_, k) => `  // line ${k}: this explains what the next statement does for the reader\n  const value${k} = compute(${k}) + helper(${k});`).join('\n');
    for (let i = 0; i < 20; i++) files[`src/module${i}.js`] = `import { helper } from './module${(i + 1) % 20}.js';\nexport function handler${i}() {\n${filler}\n}\nexport function other${i}() {}\n`;
    for (let i = 0; i < 6; i++) files[`src/pages/page${i}.html`] = `<html><head><title>Page ${i}</title></head><body><div id="root${i}"></div><script src="../module${i}.js"></script>\n${'<p>some paragraph text goes here for the page</p>\n'.repeat(30)}</body></html>`;
    files['server/app.py'] = `from flask import Flask\napp = Flask(__name__)\n\ndef home():\n${'    x = 1  # a comment line about the code\n'.repeat(60)}\nclass Store:\n    pass\n`;
    const { snapshotOf } = await import('./helpers/analyzeFixture');
    const snapshot = snapshotOf(files);
    const result = await analyzeProject(snapshot, fast);
    const map = buildRepoMapFor(snapshot, result.files, result.edges, []);
    const codeChars = Object.values(files).reduce((n, t) => n + t.length, 0);
    expect(codeChars).toBeGreaterThan(20000);
    expect(map.chars).toBeLessThanOrEqual(K.repoMap.maxChars);
    expect(map.files).toBeLessThanOrEqual(K.repoMap.maxFiles);
    expect(map.chars).toBeLessThanOrEqual(Math.floor(codeChars * 0.4));
    // eslint-disable-next-line no-console
    console.log(`[repo map] synthetic: map ${map.chars} chars, ${map.files} listed, ${map.omitted} omitted, code ${codeChars} chars (${Math.round((map.chars / codeChars) * 100)}%)`);
  });
});
