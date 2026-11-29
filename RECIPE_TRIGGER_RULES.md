# Rules for the trigger texts in a recipe

A recipe fires when one of its `triggers` matches. The `patterns` list is the risky part: a pattern is plain text that is searched for in the question and in the code the AI is shown. If the text also appears in **correct** code, the recipe fires on code that has no bug, and the AI gets a wrong hint.

## The rule

**A pattern must show the bug, not the feature.** Ask: "would this text appear in a file that does NOT have this bug?" If yes, do not use it.

| Bad (appears in correct code) | Better (appears only when the bug is there) |
|---|---|
| `<body>` for "missing body element" | the error text: `Missing body element` |
| `<title>` for "missing title" | `<title></title>` (an empty title) |
| `<script` for "script runs before the page" | `<script src=` inside `<head>` with no `defer`: use the error text `Cannot read properties of null` |
| `.js` for "API fallback serves HTML" | `Unexpected token '<'` (the real error message) |
| `let`, `const`, `null`, `return`, `value`, `name` | the error text: `ReferenceError`, `TypeError: Cannot read properties of null` |

Good patterns, in order of how safe they are:
1. **Error messages** a browser, Python or Node prints (`KeyError`, `IndentationError: unexpected indent`, `Failed to fetch`).
2. **Bug shapes** that are wrong by themselves (`=[])` as a default argument, `innerHTML = ` with a variable, `if (x = 1)`).
3. **Empty or broken values** (`href=""`, `alt=""` on a content image, `width: 100vw` together with `overflow`).

## Concrete requirements

- Never use a bare word or tag under 6 characters (`let`, `null`, `<p>`, `None`, `name`, `top`). The app already ignores these when they are the only evidence.
- Never use a tag that every page has: `<html>`, `<head>`, `<body>`, `<title>`, `<script`, `<link`, `<meta`, `<div>`.
- Prefer 1 to 3 strong patterns over 6 weak ones. One strong pattern is enough.
- A text used by 3 or more recipes is too general. Make each recipe's text specific to that recipe.
- Keywords are matched against the words of the question, so they should be words a person would say about the problem (`viewport`, `tiny`, `mobile`). They are fine as they are.
- A recipe needs at least one strong pattern, one keyword, or a scan-check tie (`skillIds`).

## How to check your work

1. Run the format check (it is part of the normal tests): `npx vitest run tests/libraryValidation.test.ts`.
2. Run the audit script on your packs and on a project with no bugs:

   `node scripts/auditRecipeTriggers.mjs <packs-folder> <folder-of-bug-free-code>`

   It lists trigger texts that are bare short words, used by 3 or more recipes, or found in at least half of the bug-free files of one type. Aim for an empty list. It also lists recipes where every trigger text is weak.
3. Run `npx vitest run` and `npx tsc --noEmit`.

## Where recipes live

`src/skillbook/library/packs/<pack>.json`, one file per language group (`html`, `css`, `javascript`, `python`, `servers`). The original upload is in `jsonfiles/`.
