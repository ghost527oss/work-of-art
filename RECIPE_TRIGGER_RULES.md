# Rules for the triggers in a recipe

A recipe is used when one of its `triggers` matches:

- `skillIds`: a PatchBay scan check found this problem (the strongest trigger).
- `patterns`: plain text searched for in the user's question **and** in the code the AI is shown (a Deep Audit window, a code snippet).
- `keywords`: single lower-case words matched against the words of the user's question (never against code).

If a pattern also appears in **correct** code, or a keyword is a word anyone might use, the recipe is used when there is no bug, and the AI gets a wrong hint.

## The rule for patterns

**A pattern must show the bug, not the feature.** Ask: "would this text appear in a file that does NOT have this bug?" If yes, do not use it.

| Bad (appears in correct code) | Why | Better |
|---|---|---|
| `<!DOCTYPE html>` for "missing doctype" | it is the fix | the scan check, or the error text |
| `<body>`, `<title>`, `<script`, `<input`, `<main>` | every page has them | an error text, or a scan-check tie |
| `async `, `fetch(` for "forgot await" | normal async code | the symptom: `Promise { <pending> }`, `[object Promise]` |
| `getElementById(` for "selector returns null" | normal DOM code | the error: `Cannot read properties of null` |
| `event.preventDefault()`, `body: JSON.stringify(` | they are the fix | the wrong shape, or keywords |
| `KeyError`, `ValueError` (bare names) | `except KeyError:` is normal code | the printed form `KeyError: '` and the keyword `keyerror` |
| `height`, `z-index`, `@container`, `<figure>`, `.then()` | valid normal code | a broken value or the error text |

Good patterns, in order of how safe they are:
1. **What the user sees**: an error message as the browser, Python, or Node prints it (`IndentationError: unexpected indent`, `Uncaught ReferenceError`, `413 PayloadTooLargeError`, `Promise { <pending> }`).
2. **Bug shapes** that are wrong by themselves: `onClick={handleClick()}`, `key={index}`, `i <= arr.length`, `=[]):` on a `def` line, `execute(f"`, `express.static(__dirname)`, `res.status(204).json(`.
3. **Empty or broken values**: `href=""`, `<title></title>`, `verify_exp: False`.

Prose patterns (like `flex items stack vertically`) never appear in code. They only match when a user types that exact phrase, so they are harmless but rarely useful.

### Kept on purpose

These texts are the mistake itself, but working code sometimes uses them deliberately, so the audit script does not flag them:
`innerHTML = `, `=[]):`, `={}):`, `eval(`, `shell=True`, `except:`, `debug=True`, `execute(f"`. Three error messages are kept although the library that prints them contains them: `Invalid hook call`, `Rules of Hooks`, `is not JSON serializable`. The list is in `scripts/auditRecipeTriggers.mjs` (`KEEP`).

## The rule for keywords

A keyword alone is enough to bring a recipe, so it must be a word a person would only say **about this problem**.

- Never a language or tool name: `html`, `css`, `javascript`, `python`, `react`, `flask`, `express`, `dom`, `api`, `json`, `browser`.
- Never a generic word: `code`, `page`, `file`, `function`, `error`, `bug`, `fix`, `check`, `review`, `name`, `read`, `low`.
- Never a broad category word that a whole group of recipes shares: `accessibility`, `forms`, `layout`, `networking`, `security`, `performance`, `data`.
- Good: symptom and topic words such as `viewport`, `tiny`, `indentation`, `keyerror`, `cors`, `flexbox`, `hooks`, `subprocess`.

## Concrete requirements

- Never use a bare word or tag under 6 characters as a pattern (`let`, `null`, `<p>`, `None`). The app ignores these when they are the only evidence.
- Prefer 1 to 3 strong patterns over 6 weak ones. One strong pattern is enough.
- Every recipe needs at least one trigger: a scan-check tie, a pattern, or a keyword.

## How to check your work

1. `npx vitest run`. This includes:
   - `tests/libraryValidation.test.ts`: the strict format of every recipe.
   - `tests/libraryNoise.test.ts`: **no recipe** for any file of the three sample projects (Deep Audit and "explain"), **no recipe** for 14 neutral questions on `.html`, `.css`, `.js`, and `.py` files, and 22 real bugs that must still find their recipe.
2. `node scripts/auditRecipeTriggers.mjs src/skillbook/library/packs <folder-of-working-code>`. Point it at a folder of working code (for example a few downloaded open-source projects). It flags patterns that are bare short words, tags every page has, or found in 2 or more working files of the recipe's own language. It exits with 1 when anything is flagged. Aim for 0.
3. `npx tsc --noEmit`.

## Where recipes live

`src/skillbook/library/packs/<pack>.json`, one file per language group (`html`, `css`, `javascript`, `python`, `servers`). Every trigger change made during the 3B-2 cleanup is listed, with its reason, in `RECIPE_TRIGGER_CHANGES.json`.
