# Roadmap: beyond CSS

This page tracks the work to grow CSS Power Compressor from a CSS-only tool into one that formats and minifies the other files web developers use. Update it whenever a phase starts or finishes. It sits in the repository root so it stays out of the published extension (`.vscodeignore` ships only `docs/*.md` and a few root files).

| Phase | What | Status |
|---|---|---|
| 1 | Formatter for every supported file type (Prettier; js-beautify for HTML/EJS since 2.0.1) | ✅ Done in 2.0.0, HTML fixed in 2.0.1 (2026-12-18) |
| 2 | Minify for JavaScript, JSON, HTML and EJS; diff preview | ✅ Done in 2.0.0 (2026-12-18) |
| 3 | Template comments: file header and section comments | ⚪ Not started |
| 4 | AI comments through the VS Code Language Model API (off by default) | ⚪ Not started |

Decisions that apply to every phase:

- **The name stays "CSS Power Compressor"** for now. A rename to something like "Web Power Formatter" can come later. Change only `displayName`, never the extension id `csspowertools.css-power-compressor`: a new id is a new Marketplace listing, and existing users would stop getting updates. The settings prefix `cssPowerCompressor.*` stays as well.
- **The CSS engine does not change.** Plain CSS keeps its own parser, its five layouts, presets, optimization levels and the preview panel. The new work covers every other language.
- **The safety rule from CSS applies everywhere.** If the input does not parse, or a check after processing fails, the file is not changed and the error says where.

## Phase 1: formatting ✅

**Languages:** SCSS, Less, JavaScript, JSX, TypeScript, TSX, JSON, JSON with Comments, YAML, Markdown, HTML, EJS.

**How it works:**

- Prettier 3 (standalone build and its plugins) formats SCSS, Less, JS, JSX, TS, TSX, JSON, YAML and Markdown.
- **HTML and EJS use js-beautify since 2.0.1.** It is the engine of VS Code's own HTML formatter.
  - The user found that Prettier re-wraps HTML text at the print width and splits tags as `</b⏎>`.
  - js-beautify runs with `wrap_line_length: 0`, and with `erb` templating for EJS.
- Prettier lives in a separate bundle, `dist/languages/index.js`, loaded on first use. It is about 3 MB and takes ~220 ms to load, so CSS-only sessions never load it.
- Files above `performance.largeFileThresholdKB` run in the existing worker thread, with Cancel.
- Options are applied in this order, later ones winning:
  1. The editor's indentation.
  2. The `code.*` settings (`printWidth`, `singleQuote`, `semi`, `trailingComma`).
  3. The project's Prettier config, if `code.useProjectPrettierConfig` is on. Only JSON configs are read (`.prettierrc`, `.prettierrc.json`, `package.json` `"prettier"`); `overrides` is ignored.
- EJS (`src/languages/ejs.ts`):
  - 2.0.1: js-beautify understands `<% %>` itself, through its `erb` templating mode. `<script>` and `<style>` elements that contain EJS are set aside and kept exactly as written.
  - Two checks run afterwards. The EJS tags must be identical and in the same order. And the set of closing tags must be unchanged.
  - 2.0.0 swapped each tag for a placeholder and formatted with Prettier. That design was removed.
- **Commands:** Format Document, plus the existing **Format** command, the action menu (`Ctrl+Alt+Shift+C`) and the editor title button now work on these languages. They always work on the whole file, never only the selection.

## Phase 2: minify ✅

| Language | Tool | Notes |
|---|---|---|
| JavaScript | terser | Script mode: top-level names are kept, so globals that other scripts use keep working. JSX and TypeScript are not minified; compile them first. |
| JSON | own | Removes whitespace outside strings only, after checking that `JSON.parse` succeeds. Numbers and escapes are kept as written. JSON with Comments is not minified. |
| HTML | html-minifier-terser | `conservativeCollapse` (one space is kept where there was whitespace), inline CSS and JS minified. |
| EJS | html-minifier-terser | EJS tags are kept as written. `<script>` and `<style>` elements that contain EJS are kept as a whole, because the minifier joins the lines next to EJS tags (`var a = <%= x %>⏎let b` would break). Afterwards the list of EJS tags must be identical, or nothing changes. |

- `comments.mode` applies to minify (keep all / keep license / remove all). Minify saves a backup first, like CSS optimization.
- **Preview:** if `previewBeforeApply` is on, or **Preview…** is chosen from the menu, the result opens in a diff editor with Apply / Discard.

## Where phases 1 and 2 ended (2.0.0)

- **Code:**
  - `src/languages/meta.ts` (language table), `src/languages/index.ts` (formatCode / minifyCode), `src/languages/ejs.ts` (EJS protection).
  - `src/commands/code.ts` (commands, diff preview, Format Document provider), `src/errors.ts` (shared ParseError).
  - The worker (`src/worker.ts`, `src/utils/workerRun.ts`) also runs code jobs.
- **Tests:**
  - `tests/unit/languages.test.ts` (30), and code jobs in `tests/unit/worker.test.ts`.
  - 9 new integration tests.
  - `tests/integration/checklist.test.ts` automates the manual release checklist on `tests/fixtures/workspace`, including the menus and the diff Apply / Discard.
  - Last full run (2.0.1): 119 unit, 51 integration and 40 browser tests passing (26 CSS rendering, 14 HTML/EJS rendering); lint and `tsc` clean.
- **Package:** `dist/css-power-compressor-2.0.0.vsix`, about 1.4 MB (1.1.2 was about 0.5 MB).
- **Measured speed** (Node, this machine):

  | Input | Format | Minify |
  |---|---|---|
  | 470 KB JavaScript | 3.8 s | 3.0 s |
  | 250 KB EJS, 3000 tags | 2.0 s | 0.1 s |

  That is why code moves to the worker at 100 KB.
- **Bugs found and fixed while building:**
  - html-minifier joins the line after an EJS tag inside `<script>`, which breaks JavaScript.
  - Prettier re-indents multi-line template literals in EJS scripts.
  - Prettier adds `</div>` when a template opens a `<div>` in two branches.
  - Comment placeholders inside HTML comments end the comment early.
  - In VS Code 1.151, the Chat view at startup made the integration tests flaky.
- **Known limits, which are candidates for later:**
  - Only JSON Prettier configs are read, and `overrides` is ignored.
  - Other languages always work on the whole file, never on a selection.
  - There is no minify for SCSS, Less, TS, JSX, YAML or Markdown.
- **Keyboard shortcuts (added in 2.0.0):**
  - `Shift+Alt+M` Minify, `Shift+Alt+P` Preview, `Shift+Alt+X` action menu, next to VS Code's `Shift+Alt+F` Format.
  - They were checked against VS Code's default keymap on Windows. The macOS keymap was not checked.
  - `Ctrl+Alt+Shift+S` was dropped because it collides with VS Code Chat.

## Phase 3: template comments (offline) — next

- **Insert File Header** command: file name, author and date from a template setting (`${fileName}`, `${author}`, `${date}`).
- **Insert Section Comment** command: asks for a title and inserts a divider at the cursor.
- The comment syntax follows the language:

  | Language | Syntax |
  |---|---|
  | CSS, SCSS, Less | `/* */` (SCSS and Less may also use `//`) |
  | JS, TS | `//` or `/** */` |
  | HTML, Markdown | `<!-- -->` |
  | EJS | `<%# %>` |
  | YAML | `#` |
  | JSON | none, so the commands are not offered |

## Phase 4: AI comments — to do

- Uses `vscode.lm` (the Language Model API, served by GitHub Copilot). There is no API key and no server of our own.
- Off by default behind a setting. The README must say that the code is sent to the model.
- The model returns only `{ line, comment }` pairs, and the extension inserts them itself, so the code cannot change. Apply goes through a diff preview, like minify.

## Changelog of this roadmap

- 2026-12-18: Phases 1 and 2 started; name change postponed at the user's request.
- 2026-12-18: Phases 1 and 2 finished and packaged as 2.0.0, committed (50cf1ad) and merged into main, then published to the Marketplace (tag v2.0.0).
- 2026-12-18: 2.0.1 switched HTML and EJS formatting to js-beautify, because Prettier broke text onto new lines. It also fixed `<%%` in EJS minify and added browser render-comparison tests for HTML and EJS (`tests/browser/markup.test.ts`).
