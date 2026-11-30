// @node: F13.2 (3B-2: trigger texts show the bug, not the feature)
// The Knowledge Library must stay quiet on correct code and on questions that describe no problem, and must still find the recipe for a real bug.
// Uses the real server picker (`pickLibrary`) over all 1,045 recipes, exactly as an AI Chat, crew, or Deep Audit request does.
import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot, type SampleId } from '../src/data/sampleRepos';
import { pickLibrary } from '../src/engine/live/libraryPicker';
import type { AIRequest } from '../src/types/contracts';

const AUDIT_QUESTION = 'Look for possible logic bugs in this file. Report only problems you can quote exactly.';

function ask(path: string, instruction: string, content?: string, taskType: AIRequest['taskType'] = 'explain'): string[] {
  const request = {
    requestId: 'noise',
    taskType,
    instruction,
    selectedPaths: [path],
    ...(content !== undefined ? { sourceContext: [{ filePath: path, content, startLine: 1 }] } : {}),
  } as AIRequest;
  return pickLibrary(request).map((e) => e.id);
}

describe('no recipe for correct code: every file of the three sample projects', () => {
  for (const id of ['static-site', 'react-frontend', 'fullstack-api'] as const satisfies readonly SampleId[]) {
    it(`${id}: a Deep Audit window and a plain "explain" request bring no recipe`, () => {
      const files = buildSampleSnapshot(id, 0).files;
      expect(files.length).toBeGreaterThan(0);
      const found: string[] = [];
      for (const f of files) {
        const content = f.content ?? '';
        for (const r of ask(f.path, AUDIT_QUESTION, content, 'audit')) found.push(`${f.path} (audit): ${r}`);
        for (const r of ask(f.path, 'Explain what this file does.', content)) found.push(`${f.path} (explain): ${r}`);
      }
      expect(found).toEqual([]);
    });
  }
});

describe('no recipe for a question that describes no problem', () => {
  const NEUTRAL = [
    'Explain what this file does.', 'What does this code do?', 'Review this page for problems.', 'Is this HTML correct?',
    'How does this JavaScript work?', 'Summarize this Python script.', 'Check this CSS please.', 'Can you look at this React component?',
    'Explain this API endpoint.', 'What is this function for?', 'Is there a bug in this code?', 'Make this page better.',
    'Walk me through this Flask app.', 'What does this Express server do?',
  ];
  for (const path of ['index.html', 'style.css', 'app.js', 'main.py']) {
    it(`${path}: ${NEUTRAL.length} neutral questions bring no recipe`, () => {
      const found = NEUTRAL.flatMap((q) => ask(path, q).map((r) => `${q} -> ${r}`));
      expect(found).toEqual([]);
    });
  }
});

describe('a real bug still finds its recipe', () => {
  // [path, question (or null for a Deep Audit of `code`), code, a recipe id that must be among the picks]
  const CASES: Array<[string, string | null, string | undefined, string]> = [
    ['index.html', 'Why does this page look tiny on a phone? Is the viewport set?', undefined, 'lib.static-page.layout.missing-viewport-meta'],
    ['main.py', 'I get IndentationError: unexpected indent', undefined, 'lib.python-app.syntax-and-indentation.indentation-error'],
    ['main.py', "SyntaxError: expected ':' after if", undefined, 'lib.python-app.syntax-and-indentation.missing-colon'],
    ['main.py', "ModuleNotFoundError: No module named 'requests'", undefined, 'lib.python-app.imports-and-types.module-not-found'],
    ['main.py', "KeyError: 'name' when I read the dict", undefined, 'lib.python-app.imports-and-types.keyerror-on-dict'],
    ['main.py', 'TypeError: Object of type datetime is not JSON serializable', undefined, 'lib.python-app.serialization.datetime-value-is-not-json-seriali'],
    ['app.js', 'I see Promise { <pending> } instead of my data', undefined, 'lib.interactive-page.code-mistakes.forgot-await'],
    ['app.js', 'Uncaught TypeError: Cannot read properties of null (reading addEventListener)', undefined, 'lib.interactive-page.startup-order.query-selector-returns-null'],
    ['App.jsx', 'Warning: Invalid hook call. Hooks can only be called inside of the body of a function component.', undefined, 'lib.web-app.react-hooks.hook-called-inside-callback'],
    ['server.js', 'I get 413 PayloadTooLargeError on upload', undefined, 'lib.api-server.express.json-body-parser-limit-rejects-a-r'],
    ['style.css', 'the text has low contrast and is hard to read', undefined, 'lib.static-page.typography.text-contrast-changes-on-hover'],
    ['main.py', null, 'def add(item, items=[]):\n    items.append(item)\n    return items\n', 'lib.python-app.imports-and-types.mutable-default-argument'],
    ['app.js', null, 'const q = new URLSearchParams(location.search).get("q");\nout.innerHTML = q;\n', 'lib.interactive-page.safety.innerhtml-with-user-text'],
    ['app.js', null, 'const result = eval(userText);\n', 'lib.interactive-page.safety.eval-on-text'],
    ['app.py', null, 'app.run(debug=True)\n', 'lib.python-app.web-framework.flask-debug-in-production'],
    ['run.py', null, 'import subprocess\nsubprocess.run(cmd, shell=True)\n', 'lib.python-app.subprocess.command-arguments-interpreted-by-s'],
    ['db.py', null, 'cur.execute(f"SELECT * FROM users WHERE id = {uid}")\n', 'lib.python-app.secrets-and-input.python-sql-format-string'],
    ['main.py', null, 'try:\n    work()\nexcept:\n    pass\n', 'lib.python-app.exceptions.broad-exception-handler-hides-unre'],
    ['App.jsx', null, '<button onClick={handleClick()}>Go</button>\n', 'lib.web-app.events.event-handler-is-called-during-reg'],
    ['List.jsx', null, 'items.map((item, index) => <Row key={index} />)\n', 'lib.web-app.react-rendering.array-index-used-as-unstable-key'],
    ['loop.js', null, 'for (let i = 0; i <= arr.length; i++) total += arr[i];\n', 'lib.interactive-page.code-mistakes.off-by-one-loop'],
    ['server.js', null, 'app.use(express.static(__dirname));\n', 'lib.api-server.express.static-middleware-exposes-unintend'],
  ];
  for (const [path, question, code, want] of CASES) {
    it(`${path}: ${question ?? 'Deep Audit of ' + JSON.stringify(code?.split('\n')[0])} -> ${want}`, () => {
      const picked = question === null ? ask(path, AUDIT_QUESTION, code, 'audit') : ask(path, question, code);
      expect(picked).toContain(want);
    });
  }
});
