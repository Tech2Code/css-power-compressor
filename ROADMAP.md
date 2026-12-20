# Roadmap: beyond CSS

This page tracks the work to grow CSS Power Compressor from a CSS-only tool into one that formats and minifies the other files web developers use. Update it whenever a phase starts or finishes. It sits in the repository root so it stays out of the published extension (`.vscodeignore` ships only `docs/*.md` and a few root files).

| Phase | What | Status |
|---|---|---|
| 1 | Formatter for every supported file type (Prettier; js-beautify for HTML/EJS since 2.0.1) | ✅ Done in 2.0.0, HTML fixed in 2.0.1 (2026-12-18) |
| 2 | Minify for JavaScript, JSON, HTML and EJS; diff preview | ✅ Done in 2.0.0 (2026-12-18); large-file audit fixes in 2.0.2 (2026-12-19) |
| 2.1 | Zero code damage: every format/minify verified per language; SCSS/Less/JSON keep value spelling; CI | ✅ Done in 2.1.0 (2026-12-20), plan: docs/superpowers/plans/2026-12-20-zero-damage-and-production-readiness.md |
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
  - Text joining is done by `src/languages/text.ts`, not by js-beautify. js-beautify's `preserve_newlines: false` also joins EJS control tags onto one line, and it knows nothing about CSS `white-space`. `text.ts` works as follows:
    - It tokenizes HTML/EJS (tags with attributes, EJS tags, comments, and raw `pre`/`textarea`/`script`/`style` elements).
    - It joins whitespace that contains a line break inside text into one space, and whitespace alone between tags into one line break.
    - It never joins next to EJS control tags.
    - It sets aside elements made whitespace-sensitive by an inline style or a `.class` rule in a `<style>` of the same file, replacing each with an empty element of the same name so the layout stays block or inline.
  - `applyEjsWhitespaceControl` (`ejs.ts`) applies EJS's own whitespace rules first (`<%_`, `_%>`, `-%>`, checked against the ejs source). Without that, the formatter's indentation and the minifier's collapsed spaces showed up in the output.
  - The browser render tests found every one of these cases.
- **Deep audit (2.0.1).** It was started because Production on a selection that began after `.poem` deleted that rule.
  - Sweeps over every selection (`tests/audit`, `npm run test:audit`) found five bug classes, all fixed with regression tests:
    1. a rule without a selector was dropped;
    2. a CSS value was cut in two;
    3. a JS sub-expression was minified away;
    4. the HTML minifier added tags to partial markup;
    5. YAML and Markdown were broken by Format Selection.
  - The rule now: a selection must be complete code.
  - A real-world pass found two more bugs, both fixed with regression tests. Bootstrap, Bulma, normalize.css and animate.css were checked in a browser at every level, and ejs's own JS was minified and formatted.
    1. Advanced rewrote custom property values.
    2. A comment inside a value survived "remove all". That means whole CSS rules or declarations, whole JS statements and whole HTML elements; YAML and Markdown have no Format Selection.
- **Format Selection (2.0.1):** `formatLines()` in `src/languages/index.ts`.
  - JS and TS use Prettier's `rangeStart`/`rangeEnd`. The other languages use a fragment: remove the common indentation, format, put the indentation back. HTML/EJS lines inside protected spans are never re-indented.
  - Measured: Prettier's range has no effect for SCSS, YAML and Markdown, and it formats the whole file for JSON. That is why those use fragments.
- **Embedded CSS/JS (2.0.1):** `embeddedAt()` in `text.ts` finds a selection inside `<style>` or a JavaScript `<script>`.
  - `activeCssEditor()` accepts such CSS, so every CSS command works on it.
  - `runCode` sends such JavaScript to Prettier or terser, with the selection's indentation.
  - Known limit: output with a multi-line template literal is not re-indented.
  - The user asked for both behaviours for `<pre>` and `<textarea>`, so `code.joinPreformattedLines` (default off) joins those lines too, knowing it changes the page.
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
  - Last full run (2.0.1): 150 unit, 73 integration, 41 browser and 16 audit tests passing (browser: 26 CSS, 15 HTML/EJS rendering; audit: every selection of the fixtures, 0 bugs); lint and `tsc` clean.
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
  - JSON Format Selection formats the whole file inline to line up its tokens (about 1 ms per KB); very large JSON files could move it to the worker.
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

- 2026-12-20: 2.1.0 zero-damage release prepared on `development`: verification for every language, comment and value-spelling fixes, Restricted Mode hardening, quiet format-on-save errors, CI. Deferred: YAML `.prettierrc` support.

- 2026-12-18: Phases 1 and 2 started; name change postponed at the user's request.
- 2026-12-18: Phases 1 and 2 finished and packaged as 2.0.0, committed (50cf1ad) and merged into main, then published to the Marketplace (tag v2.0.0).
- 2026-12-18: 2.0.1 switched HTML and EJS formatting to js-beautify, because Prettier broke text onto new lines. It also fixed `<%%` in EJS minify and added browser render-comparison tests for HTML and EJS (`tests/browser/markup.test.ts`).
- 2026-12-19: 2.0.2 deep audit on large files (`playground/large/`, see docs/TESTING.md). Fixed: HTML minify dropping end tags of partials, clean-css breaking nested CSS and `@layer` in `<style>` (now the extension's own engine), a `<` in text, terser dropping function names, trailing commas added to JSON with Comments. Format Selection now widens to whole blocks like VS Code's formatters (JSON token line-up, balanced braces for SCSS/Less/CSS, whole elements for HTML/EJS, whole statements in `<script>`); EJS two-branch templates minify. Minify menus show only where minify exists. Committed and tagged v2.0.2 (merged into main); publishing is done by hand with `vsce publish --packagePath dist/css-power-compressor-2.0.2.vsix`.
