// @node: F17.4
// Bug counts per window (each finding once per window), the Security window's union (tagged security, or in an
// auth / login / env / configuration file), the area filter the run will use (F17.10), and the spiders per sill.
import { describe, expect, it } from 'vitest';
import { ENV_FILE, isSecurityFile } from '../src/config/securityMatch';
import { areaBugCounts, findingsInAreas, securityFindingIds, spiderCount, spiderCounts } from '../src/engine/areaBugs';
import type { Finding } from '../src/engine/scanFindingTypes';
import type { FileUnderstanding } from '../src/engine/understandTypes';
import type { AreaId } from '../src/store/shellView';

const f = (id: string, path: string, areas: AreaId[]): Finding => ({
  id, skillId: 's', primary: areas[0]!, areas, severity: 'low', certainty: 'found', fix: 'guided', path, firstLine: 1, lastLine: 1, snippet: [],
});
const file = (path: string, labels: FileUnderstanding['labels'] = []): FileUnderstanding =>
  ({ path, labels, confidence: 'high', evidence: [], needsReview: false, basis: 'content', ignored: false }) as FileUnderstanding;

describe('security-sensitive files by name', () => {
  it('matches auth, login, env and configuration files', () => {
    for (const p of ['src/auth.js', 'server/routes/login.ts', 'lib/session-store.js', 'api/tokens.js', 'utils/password_hash.py', 'config/secrets.json', 'oauth/callback.js', 'jwt.js', 'middleware/permissions.ts', 'credentials.yml', 'authentication/index.ts', '.env', '.env.local', 'apps/web/.env.production'])
      expect(isSecurityFile(p)).toBe(true);
    expect(isSecurityFile('settings.json', ['configuration'])).toBe(true);
  });
  it('does not match other files (author is not auth, environment is not .env)', () => {
    for (const p of ['src/author.js', 'docs/environment.md', 'index.html', 'styles/tokenizer-theme.css', 'a.env.bak/x.js']) expect(isSecurityFile(p)).toBe(false);
    expect(ENV_FILE.test('my.env')).toBe(false);
  });
});

describe('counts per window', () => {
  const files = [file('index.html', ['frontend']), file('src/auth.js', ['backend']), file('config/app.json', ['configuration'])];
  const findings = [
    f('a', 'index.html', ['frontend']),
    f('b', 'src/auth.js', ['backend']), // also Security, by its file name
    f('c', 'server.js', ['backend', 'security']), // tagged both: counts once in each
    f('d', 'config/app.json', ['backend']), // also Security, by its label
    f('e', 'api/x.js', ['api_data']),
    f('f', 'index.html', ['frontend', 'api_data']),
  ];
  it('each window counts a finding once', () => {
    expect(areaBugCounts(findings, files)).toEqual({ frontend: 2, backend: 3, security: 3, api_data: 2 });
  });
  it('the Security set is the union of tagged findings and findings in security files', () => {
    expect([...securityFindingIds(findings, files)].sort()).toEqual(['b', 'c', 'd']);
  });
  it('the area filter (for the run, F17.10) returns each finding once', () => {
    expect(findingsInAreas(findings, ['security'], files).map((x) => x.id)).toEqual(['b', 'c', 'd']);
    expect(findingsInAreas(findings, ['frontend', 'api_data'], files).map((x) => x.id)).toEqual(['a', 'e', 'f']);
    expect(findingsInAreas(findings, [], files)).toEqual([]);
  });
  it('no findings: every window is 0', () => {
    expect(areaBugCounts([], files)).toEqual({ frontend: 0, backend: 0, security: 0, api_data: 0 });
  });
});

describe('spiders per sill', () => {
  it('grows with the bug count and is capped at 8', () => {
    const table = [[0, 0], [1, 1], [2, 2], [3, 2], [4, 3], [8, 4], [16, 5], [32, 6], [64, 7], [128, 8], [1000, 8], [-1, 0], [Number.NaN, 0]];
    for (const [bugs, n] of table) expect(spiderCount(bugs!)).toBe(n);
  });
  it('never more than 32 on the screen', () => {
    const s = spiderCounts({ frontend: 5000, backend: 5000, security: 5000, api_data: 5000 });
    expect(Object.values(s).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(32);
    expect(spiderCounts({ frontend: 0, backend: 1, security: 0, api_data: 4 })).toEqual({ frontend: 0, backend: 1, security: 0, api_data: 3 });
  });
});
