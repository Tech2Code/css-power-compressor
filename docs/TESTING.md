# Testing

Current results are recorded in `FINAL-QA-REPORT.md`. This page explains the suites.

```bash
npm run compile            # required by all suites below
npm run test:unit
npm run test:browser       # needs Edge or Chrome (or BROWSER_PATH)
npm run bundle && npm run test:integration
npm run perf
npm run lint
```

## Unit tests (`tests/unit`, Mocha, plain Node)

| File | Covers |
|---|---|
| `scan.test.ts` | Whitespace collapsing outside strings and comments; hex escapes that end in whitespace (`.\31  .b`); splitting at top-level commas; combinator spacing that leaves `:nth-child(2n+1)`, `[a~=b]` and `.a\+b` alone. |
| `printer.test.ts` | Exact output of all five modes (the spec examples); nested at-rules; comments (trailing, between selectors, padded, `/*!`); empty files and empty rules; hacks; `!important`; multi-line values; empty custom properties; statements; root-level declarations; nesting. |
| `optimizer.test.ts` | Level ordering; risky toggles only at Aggressive; overrides; inline cssnano options; each optimization enabled alone; cascade, `!important` and specificity preserved; modern functions survive; the three comment modes and patterns. |
| `engine.test.ts` | Parse errors with locations; UTF-8 byte sizes; invalid comment patterns; CRLF input; formatting is lossless (`minify(pretty(x)) == minify(x)`); validation of custom presets. |
| `compat.test.ts` | `tests/fixtures/modern.css` (modern at-rules, nesting, functions, data URLs, Unicode, escapes, hacks) × 4 layouts × 5 levels: the output parses, required tokens survive, and a second run changes nothing. Formatting keeps every declaration in order. A regression test checks that formatting scales linearly. A roughly 1 MB stylesheet is processed in bounded time. |
| `worker.test.ts` | The worker thread returns exactly the inline result, rethrows parse errors with their location, and Cancel terminates a long run in under 2 s. |

## Browser validation (`tests/browser`, puppeteer-core with a local Edge or Chrome)

`tests/fixtures/page.html` is rendered with `site.css` (a realistic stylesheet with plenty to optimize) and with `modern.css`, at 375 px and 1280 px. For every element and its `::before`/`::after`, every computed property is captured for the original and for each transformed stylesheet, then compared. This runs for each layout at level None, and for minify and pretty at every optimization level. Aggressive ignores `animation-name`, `z-index` and custom properties, which it changes by design.

**Pixel oracle.** `getComputedStyle` sometimes serializes equivalent values differently. For example, `linear-gradient(to bottom, #fff 0%, #f5f5f5 100%)` keeps its explicit `0%`/`100%` stops, while the optimized `linear-gradient(180deg,#fff,#f5f5f5)` does not, although both paint the same. Differences in paint-only properties (`background-image`, `mask-image`, `border-image-source`, `list-style-image`) are therefore not accepted on the text alone. Instead, full-page screenshots of both versions are compared pixel by pixel and must match within ±2 per channel. Chromium dithers gradients, and rendering the *same* CSS twice already differs by 1. For screenshots, animations are frozen at a fixed point (`animation-delay:-10s; animation-play-state:paused`) so frames are comparable. Two sanity tests make sure both oracles detect real changes.

## Integration tests (`tests/integration`, @vscode/test-electron)

These run inside a downloaded VS Code with `--disable-extensions` and a temporary user-data and extensions folder, so they never touch your own profile. `VSCODE_VERSION` picks the build (default: latest stable). `EXTENSION_PATH` runs them against an unpacked VSIX instead of the source folder.

They cover:

- **Activation:** every contributed command is registered.
- **Menus:** the editor title button (CSS-only `when`, navigation group, icon files exist), the context submenu.
- **Keybindings:** none collides with VS Code's default keybindings file.
- **Editing commands:**
  - Minify is one undoable edit, and redo works.
  - Dirty documents work.
  - Structured layout, Format CSS with the editor's indentation, and Custom Formatting from settings.
  - Selection formatting keeps indentation; CRLF documents stay CRLF.
  - Parse failure leaves the document unchanged; non-CSS files are ignored.
  - Large inputs go through the bundled worker thread with progress; the backup is written.
- **Format Document provider**, when chosen as the default formatter.
- **Preview panel:**
  - Recompute, then Apply (the panel closes); Cancel.
  - Copy Output to the clipboard.
  - Malformed webview messages are ignored; a parse failure is never applied.

## Performance (`tests/perf`)

`npm run perf` generates stylesheets of about 10 KB, 100 KB, 1 MB and 5 MB (the fixtures repeated with unique class names) and records wall-clock time, peak heap growth and output size for Pretty, Structured and Minify at levels None to Aggressive. The table is written to `test-reports/performance.md`. These numbers are measurements of one machine, not pass/fail thresholds. The pass/fail scaling check lives in `compat.test.ts`.

## Writing tests

Every bug fix gets a regression test that fails without the fix. Test behavior (output text, document state), not internals.
