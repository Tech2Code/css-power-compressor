# Testing

This page explains the suites, what they do not cover, and the last measured performance.

```bash
npm run compile            # required by all suites below
npm run test:unit
npm run test:corpus        # every language × size and edge input (~2–4 min)
npm run test:browser       # needs Edge or Chrome (or BROWSER_PATH)
npm run bundle && npm run test:integration
npm run perf
npm run lint
```

## Corpus matrix (`tests/corpus`, `npm run test:corpus`)

Runs format and minify (where minify exists) for every language on the tracked `playground/large/` files and `tests/fixtures/`, in these variants: empty, tiny (with a two-line block comment), large, about 1 MB (CSS, JS, JSON, HTML), already minified, CRLF, BOM + Unicode (`héllo 😀 مرحبا`), and truncated at 60% (malformed). It asserts:

- a valid input is never refused and returns a string; only truncated input may be refused;
- formatting is idempotent (`format(format(x)) === format(x)`);
- the Unicode text survives, and a BOM never appears after position 0;
- a CRLF input gives the same LF-normalized result as its LF twin;
- CSS formatting keeps every comment.

Each case has its own time limit, so a hang fails fast and names the case. CI runs it on Linux and Windows (where git checks the files out with CRLF).

## Verification tests (`tests/unit/verify.test.ts`)

Pin every safety check: each accepts the changes Prettier or js-beautify make legitimately (quote style, list markers, layout) and refuses a real change (a dropped comment or list item, a changed value, string, URL, tag or key, a reordered element, a YAML alias bomb). Removing a check makes its tests fail.

## Unit tests (`tests/unit`, Mocha, plain Node)

| File | Covers |
|---|---|
| `scan.test.ts` | Whitespace collapsing outside strings and comments; hex escapes that end in whitespace (`.\31  .b`); splitting at top-level commas; combinator spacing that leaves `:nth-child(2n+1)`, `[a~=b]` and `.a\+b` alone. |
| `printer.test.ts` | Exact output of all five modes (the spec examples); nested at-rules; comments (trailing, between selectors, padded, `/*!`); empty files and empty rules; hacks; `!important`; multi-line values; empty custom properties; statements; root-level declarations; nesting. |
| `optimizer.test.ts` | Level ordering; risky toggles only at Aggressive; overrides; inline cssnano options; each optimization enabled alone; cascade, `!important` and specificity preserved; modern functions survive; the three comment modes and patterns. |
| `engine.test.ts` | Parse errors with locations; UTF-8 byte sizes; invalid comment patterns; CRLF input; formatting is lossless (`minify(pretty(x)) == minify(x)`); validation of custom presets. |
| `compat.test.ts` | `tests/fixtures/modern.css` (modern at-rules, nesting, functions, data URLs, Unicode, escapes, hacks) × 4 layouts × 5 levels: the output parses, required tokens survive, and a second run changes nothing. Formatting keeps every declaration in order. A regression test checks that formatting scales linearly. A roughly 1 MB stylesheet is processed in bounded time. |
| `worker.test.ts` | The worker thread returns exactly the inline result, rethrows parse errors with their location, and Cancel terminates a long run in under 2 s. Code jobs (format/minify of other languages) match the inline call and keep error locations. |
| `languages.test.ts` | Language mapping (`*.ejs` by file name). Exact formatter output for each language; HTML never wraps text or splits a tag (regression for 2.0.0); `<pre>`/`<textarea>` kept and no blank line before `</style>`/`</script>`; editor and quote options; JSON big numbers; syntax errors with line. EJS format: every tag kept in order; stable on a second run; `<script>`/`<style>` and HTML comments with EJS kept as written; template literals in plain scripts kept; a two-branch template gets no extra closing tag; unclosed tag location. Minify also: literal `<%%` (regression), short boolean attributes, short parse errors with location and `&lt;` hint. Minify: JavaScript keeps top-level names and follows the comment mode; JSON keeps strings and big numbers; HTML keeps `<pre>` and minifies inline CSS/JS; EJS keeps tags and scripts with EJS; refused languages. |

## Browser validation (`tests/browser`, puppeteer-core with a local Edge or Chrome)

`tests/fixtures/page.html` is rendered with `site.css` (a realistic stylesheet with plenty to optimize) and with `modern.css`, at 375 px and 1280 px. For every element and its `::before`/`::after`, every computed property is captured for the original and for each transformed stylesheet, then compared. This runs for each layout at level None, and for minify and pretty at every optimization level. Aggressive ignores `animation-name`, `z-index` and custom properties, which it changes by design.

**Pixel oracle.** `getComputedStyle` sometimes serializes equivalent values differently. For example, `linear-gradient(to bottom, #fff 0%, #f5f5f5 100%)` keeps its explicit `0%`/`100%` stops, while the optimized `linear-gradient(180deg,#fff,#f5f5f5)` does not, although both paint the same. Differences in paint-only properties (`background-image`, `mask-image`, `border-image-source`, `list-style-image`) are therefore not accepted on the text alone. Instead, full-page screenshots of both versions are compared pixel by pixel and must match within ±2 per channel. Chromium dithers gradients, and rendering the *same* CSS twice already differs by 1. For screenshots, animations are frozen at a fixed point (`animation-delay:-10s; animation-play-state:paused`) so frames are comparable. Two sanity tests make sure both oracles detect real changes.

`markup.test.ts` (same browser) checks that HTML and EJS look the same after format and minify.

- **Fixtures:**
  - `tests/fixtures/markup/site.html`: a realistic page.
  - `tricky.html`: `<pre>` with two leading newlines, glued inline-block elements, labels with inputs, JSON-LD and `text/template` scripts, `onclick`, `<noscript>`, Unicode, `&nbsp;`, and long lines.
  - `page.ejs`: branches, loops, attributes, `<%%`, `<%_ _%>`, `-%>`, text written over several lines, a `white-space: pre-wrap` element, and a script with data.
  - `tricky.html` also has `.poem` (`white-space: pre-line` from a `<style>` class, nested), an inline `white-space: pre` span, a multi-line `title`, and paragraphs written over several lines.
- **Variants:** each fixture is rendered as written and after formatting (2 spaces, tabs) and minifying (keep and remove comments). EJS is rendered with the real `ejs` package and two data sets.
- **Compared at 375 and 1280 px:**
  - `innerText`, which includes the spaces between inline elements;
  - the element tree with attributes;
  - form values, `<pre>` text, and script output;
  - the result of clicking `onclick` elements;
  - full-page screenshots, which must match within ±2 per channel.

  Two attribute values are compared differently. The viewport meta content ignores spaces. Inline handlers are compared by clicking.
- **Also checked:** formatting twice changes nothing. Two sanity tests make sure an added space between glued inline elements, and a change inside `<pre>`, are detected.

## Audit suite (`tests/audit`, `npm run compile && npm run test:audit`; the HTML/EJS part needs Edge or Chrome)

This suite tries every selection, the way the extension processes one. Whatever it accepts must leave the file meaning the same; everything else must be refused.

| Suite | Selections tried | Oracle |
|---|---|---|
| CSS (`site.css`, `modern.css`, `audit/sample.css`) | Every line range, plus mid-line starts before, at and after `{` | Production and Format; the `(context, selector, property)` set of the whole sheet must be unchanged |
| JavaScript (`audit/sample.js`, a program that records its results) | Every line range | Minify and format alone; the program's results must be unchanged |
| Format Selection (SCSS, Less, JSON, TypeScript, JavaScript) | Every line range | Formatting the whole file afterwards must equal formatting the original |
| HTML/EJS (`markup/site.html`, `tricky.html`, `page.ejs`) | Every line range | Format Selection and Minify Selection; the page is rendered in a browser (EJS with two data sets) and must not change |
| Embedded CSS/JS | Every line range inside `<style>` / `<script>` | Computed styles, text and script output unchanged (see below) |

- **Embedded CSS/JS** (`markup/site.html`, `tricky.html`, `workspace/embedded.html`): every line range inside a `<style>` (Production, Pretty, Structured) or a `<script>` (Format, Minify), placed the way `adaptOutput` places it. The page must keep every computed style of every element at 375 and 1280 px, its text, and its script's output.

The suite found every bug in the 2.0.1 "Bug fixes" list that concerns selections.

**Real-world check (manual, before 2.0.1).**

- **CSS:** normalize.css 8, animate.css 4, Bootstrap 5.3 and Bulma 1.0 (downloaded with `npm pack`), each with every layout at level None and at Conservative, Standard and Advanced.
  - The test page uses each sheet's classes (up to 700) and common elements. Every computed style is compared at two widths.
  - A second run must not change the output.
  - It found the custom-property and comment-in-value bugs listed in the 2.0.1 Changelog. After the fixes, the only difference is Bootstrap's striped gradient: `transparent 25%` after a 25% stop becomes `transparent 0`. The computed text differs, but screenshots are identical.
- **JavaScript:** ejs 7's own `lib/cjs/*.js` were minified and formatted, then used to render templates. The output was identical. Each one also has a unit or integration regression test.

**Large-file audit (manual, 2.0.2).** A generated corpus in `playground/large/` (tracked since 2.1.0, so CI can run the corpus matrix; not shipped in the VSIX) holds real libraries and crafted edge cases: 300–650 KB each of HTML, EJS, JavaScript (js-yaml, js-beautify and marked, plus a probe that prints 63 results), TypeScript (msal sources, the VS Code API declarations), JSON (`package-lock.json` plus big numbers and escapes), JSON with Comments, YAML, Markdown, SCSS, Less and CSS. An `edge.html` page adds glued inline elements of every kind, a `<` in text, implied end tags, and modern CSS (nesting, `@layer`, `@container`).

- **Whole files:** format (2 spaces, and tabs with other options), minify with each comment mode, format then minify, minify then format.
- **Oracles:** Prettier's AST comparison (`__debug.parse` with `massage`, with `a || b || c` chains flattened); JSON and YAML values; the JavaScript probe run in a VM; every page rendered in a browser (EJS with two data sets: text, element tree, form values, `<pre>`/`<textarea>`, script output, clicks, computed styles); formatting twice changes nothing.
- **Selections:** 150 seeded random line ranges per file, processed as the extension processes them, with the same oracles. CSS also starts some selections mid-line.
- It found the 2.0.2 bugs: stray end tags dropped, clean-css breaking nested CSS and `@layer`, a `<` in text, function names lost, trailing commas added to JSON with Comments, a Prettier range failure in TypeScript, and the Format Selection refusals that VS Code's formatters avoid by widening. Each has a unit or integration regression test.
- The exhaustive audit suite above then found that Minify Selection re-indented the lines of a multi-line `<textarea>` or `<pre>`, once partial markup was no longer refused; its HTML/EJS test now places the result as the extension does (`indentOutside`).

## Integration tests (`tests/integration`, @vscode/test-electron)

These run inside a downloaded VS Code with `--disable-extensions` and a temporary user-data and extensions folder, so they never touch your own profile. `VSCODE_VERSION` picks the build (default: latest stable). `EXTENSION_PATH` runs them against an unpacked VSIX instead of the source folder.

They cover:

- **Activation:** every contributed command is registered.
- **Menus:** the editor title button (CSS-only `when`, navigation group, icon files exist), the context submenu.
- **Keybindings:** none collides with VS Code's default keybindings file. Modifiers are compared in any order, and the extension's own entries are skipped. A sanity assertion makes sure the check sees VS Code's `Shift+Alt+C`. The short `Shift+Alt+M/P/X` shortcuts exist and work in every supported language.
- **Editing commands:**
  - Minify is one undoable edit, and redo works.
  - Dirty documents work.
  - Structured layout, Format CSS with the editor's indentation, and Custom Formatting from settings.
  - Selection formatting keeps indentation; CRLF documents stay CRLF.
  - Parse failure leaves the document unchanged; unsupported files are ignored; CSS layout commands leave other languages alone.
  - Large inputs go through the bundled worker thread with progress; the backup is written.
- **Other languages:** Format (JavaScript, editor indentation, one undo step); Minify (JSON, JavaScript); EJS format then minify with tags unchanged; TypeScript minify refused; syntax error leaves the file unchanged; large files through the worker; `previewBeforeApply` opens a diff and changes nothing; Format Document for YAML; the nearest project `.prettierrc` is used, skipping a `package.json` without a `"prettier"` key. `runTest.ts` opens a temporary workspace folder for that test.
- **Format Document provider**, when chosen as the default formatter.
- **Release checklist** (`checklist.test.ts`) runs the manual release checks on real files.
  - `runTest.ts` opens a temporary copy of `tests/fixtures/workspace`, which has one sample file per language, a broken file, an EJS template with branches, and a `prettier-project/` with a `.prettierrc` two folders up.
  - **CSS:** Minify and undo; the action menu with Enter on the first item (Production CSS); Structured; the Preview panel.
  - **JavaScript:** the action menu offers Format first; Minify and undo.
  - **Diff preview:** Preview Format, with **Apply** pressed through `notification.acceptPrimaryAction`; `previewBeforeApply`, then dismissing the question discards.
  - **Errors:** a syntax error leaves the file unchanged.
  - **EJS:** format and minify keep the tags and the script; the branch template is formatted with no closing tag added.
  - **Other languages:** JSON big numbers; HTML `<pre>`; TypeScript minify refused and format works; Markdown, YAML and SCSS formatting; a plain text file is never changed; the project `.prettierrc` is used.
  - Menus are driven with `quickInput.next` / `quickInput.accept`.
  - The HTML menu has two Format items (`<pre>` kept, `<pre>` joined).
  - Format Selection: the Format command with a selection (JavaScript), and right-click Format Selection (HTML). Only the selected lines change.
  - Minify Selection: in HTML only the selected line is minified (indentation kept); in JavaScript only the selected statement; half a JSON object is refused and nothing changes. The context menu has Minify Selection (selection only, group `1_modification@99`).
  - Partial selections are refused and change nothing:
    - Production on CSS selected from after the selector (the `.poem` case);
    - minify of part of a JavaScript expression inside `<script>`;
    - Minify Selection of a lone `<div>` (no end tag added);
    - Format Selection in YAML.
  - Format Selection widens like VS Code's formatters (2.0.2): a CSS selection that leaves a rule open, a few JSON members, an SCSS selection that closes a block, and part of a statement inside `<script>`.
  - The EJS template with a `<div>` opened in two branches is minified with one `</div>`.
  - `comments.html`: plain Minify keeps comments under the default `comments.mode`; **Minify — also remove comments** removes the HTML comment, the `/*!` license comment and the `//` comment.
  - `embedded.html`: Structured Media Query, Minify and the CSS menu run on CSS selected inside `<style>`; Format and Minify run on JavaScript inside `<script>`; Format Selection formats CSS inside `<style>`; only the selected rule (or JavaScript line) is minified; a whole `<style>` selected with its tags gets Structured on its CSS; a whole `<script>` opens the JavaScript menu; a selection that leaves `<style>` changes nothing.
  - Results are awaited with `until()`, which polls up to 8 s, instead of fixed sleeps.
  - Undo focuses the editor first. Fixed sleeps made the menu and notification tests flaky.
  - `tests/fixtures/workspace` is excluded from `tsc` and ESLint, because it contains deliberately broken files.
- The test profile turns off VS Code's chat features (`chat.disableAIFeatures`). Newer builds otherwise open the Chat view at startup; it takes keyboard focus, and `undo` and Format Document then act on the chat input, not the test editor.
- **Preview panel:**
  - Recompute, then Apply (the panel closes); Cancel.
  - Copy Output to the clipboard.
  - Malformed webview messages are ignored; a parse failure is never applied.

## Performance (`tests/perf`)

`npm run perf` generates stylesheets of about 10 KB, 100 KB, 1 MB and 5 MB (the fixtures repeated with unique class names) and records wall-clock time, peak heap growth and output size for Pretty, Structured and Minify at levels None to Aggressive. The table is written to `test-reports/performance.md` (git-ignored). These numbers are measurements of one machine, not pass/fail thresholds. The pass/fail scaling check lives in `compat.test.ts`.

Last run (1.1.2, 2026-12-17, Windows 11 x64, Node 22.22.3), in wall-clock time:

| Input | Pretty | Structured | Minify (layout only) | Minify Standard | Minify Advanced | Minify Aggressive |
|---|---:|---:|---:|---:|---:|---:|
| 15 KB | 44 ms | 16 ms | 13 ms | 152 ms | 134 ms | 97 ms |
| 102 KB | 89 ms | 98 ms | 107 ms | 273 ms | 393 ms | 437 ms |
| 1 MB | 511 ms | 476 ms | 442 ms | 1.2 s | 1.7 s | 1.8 s |
| 5 MB | 2.5 s | 2.3 s | 2.1 s | 4.3 s | 6.1 s | 6.2 s |

- Size reduction on the fixture: about 16% (layout only), 19% (Standard), 37% (Advanced).
- Peak heap growth: about 90 MB at 1 MB and about 480 MB at 5 MB (Advanced).

## Not covered by automated tests

| Item | Status |
|---|---|
| macOS / Linux | Not tested. The code is platform-neutral; the case-sensitive lookup for vsce's lowercased `readme.md`/`changelog.md` is untested on Linux. |
| Browsers other than Chromium | Browser validation runs on Edge only. Firefox and Safari are not available headless here. |
| Keybinding-collision check | Checked against the Windows default keymap only, not macOS. |
| Action QuickPick, Manage Presets, Restore Defaults, Open Backup | Not automated: they need interactive pickers or modal dialogs. Their building blocks (presets, settings, backups) are covered. |
| Clicks inside the preview panel | Partially covered. The panel's message protocol is tested in real VS Code; DOM clicks are not automated. |
| Preserve Everything hidden from the action menu (1.1.1) | No automated test, because QuickPick contents are not automated. |

## Writing tests

Every bug fix gets a regression test that fails without the fix. Test behavior (output text, document state), not internals.

## Format verification cost

JavaScript/TypeScript format results are verified by comparing normalized ASTs (`src/languages/verify.ts`). Measured on `playground/large/large.js` (about 420 KB, Node 22, Windows, warm, best of 3), Format Document takes:

| Case | Time |
|---|---|
| 2.0.2 equivalent (one plain Prettier pass, no check) | 0.62 s |
| 2.1.0, file not yet formatted | 1.25 s |
| 2.1.0, already formatted (LF) | 1.01 s |
| 2.1.0, already formatted (CRLF) | 0.87 s (same as LF within noise) |

The same measurement on `playground/large/large.ts` (about 460 KB, TypeScript): 1.43 s when the file is not yet formatted, 0.90 s when it already is (LF), 0.94 s (CRLF).

The extra time is the second Prettier pass that proves the output is stable plus the AST comparison. An already formatted file skips the second pass. Accepted because it guards against silently changing code.
