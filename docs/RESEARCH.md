# Research

This research was done before the architecture was fixed. Package versions come from the npm registry (`npm view`) on 2026-12-17. VS Code API facts were checked against the API this extension uses (`engines.vscode ^1.90.0`, `@types/vscode` 1.90). The integration tests run on a current stable VS Code build.

## 1. Existing tools

| Tool | Version (last publish) | What it is | Strengths | Limits for this product |
|---|---|---|---|---|
| **cssnano** | 10.1.1 (2026-12) | PostCSS-based minifier built from many small transforms. In v10, presets and plugins are built in. | AST-based; every transform can be switched off; browser-target aware (browserslist + caniuse-lite); pure JavaScript; actively maintained. | Minifies only; no readable layouts. |
| **CSSO** | 5.0.5 (2023-02) | Minifier with structural optimizations (rule restructuring), on css-tree. | Strong rule restructuring. | Not updated since 2023, so modern syntax support lags. Restructuring is coarse-grained, with few switches. |
| **clean-css** | 5.3.3 (2026-11) | Mature standalone minifier with level 0/1/2 optimizations. | Fine-grained levels, compatibility modes, its own beautify output. | Own tokenizer, not a standard AST. Fewer modern at-rules handled explicitly. |
| **Lightning CSS** | 1.33.0 (2026-07) | Rust parser, transformer and minifier, distributed as native binaries. | Very fast; strong modern-CSS and target support. | Platform-specific binaries per OS and CPU (a universal VSIX gets bigger, or per-platform VSIXs are needed). Prints only minified or pretty output. |
| **PostCSS** | 8.5.35 (2026-12) | CSS parser, AST and plugin host. | Standard AST; keeps raws (comments, spacing); parses nesting and modern at-rules. | Not a minifier or formatter on its own. |
| **Prettier** | 3.10.3 (2026-12) | Opinionated code formatter. | Excellent readable output. | One fixed style. No one-line rules, no structured-media layout, no minification. Large dependency. |
| **VS Code built-in CSS formatter** | ships with VS Code | Formatter from the CSS language service. | Always available. | Readable layout only; no compact layouts; no optimization. |
| **Typical Marketplace "minify" extensions** | various | Wrap a minifier (often clean-css, csso or older cssnano), usually writing `.min.css` on save. | Simple. | Usually one layout, few or no options, no preview, sometimes many languages with uneven support. |
| **Typical Marketplace "beautify" extensions** | various | Wrap js-beautify or Prettier. | Readable output. | No compression; few compact layouts. |

**The gap:** no single tool combines (a) several compact human-readable layouts, especially one-rule-per-line with expanded `@media` blocks, (b) a configurable, target-aware optimizer, (c) a live preview with byte savings, and (d) editor-safe application (undo, selections, unsaved documents).

## 2. Compression techniques

Columns: **Safe?** means the output renders the same for valid CSS. **Default** is the lowest level where the technique is on (C = Conservative, S = Standard, A = Advanced, Agg = Aggressive). **Engine** is the code that does the work.

| # | Technique | What it does | Safe? | Can change rendering? | Default | Engine |
|---|---|---|---|---|---|---|
| 1 | Whitespace removal | Drops optional spaces | Yes | No | Layout (all minify) | Own printer; cssnano `normalizeWhitespace` inside values |
| 2 | Line-break removal | Joins onto one line | Yes | No | Layout | Own printer |
| 3 | Comment handling | Keep all, keep `/*!`/`@license`/patterns, or remove all | Yes | No | Keep all | Engine (`walkComments`) |
| 4 | Semicolon optimization | Drops the last `;` in a block | Yes (never at root, so selections stay valid) | No | Minify layout | Own printer |
| 5 | Color shortening | `#ff0000`→`#f00`/`red` | Yes | No | S | cssnano `colormin` (`hex`, `rgb`, `hsl`, `name`) |
| 6 | Zero-value optimization | `0px`→`0` where valid | Yes (target-aware) | No | S | `convertValues` |
| 7 | Numeric optimization | `0.50`→`.5` | Yes | No | S | `convertValues` |
| 8 | Unit optimization | `500ms`→`.5s`, `360deg`→`1turn` | Yes | No | S | `convertValues` |
| 9 | Quote optimization | Normalize string quotes; unquote `url()` | Yes | No | S | `normalizeString`, `normalizeUrl` |
| 10 | Property shorthand normalization | Order and shorten shorthand values | Yes | No | S | `orderedValues`, `normalizePositions`, `normalizeRepeatStyle` |
| 11 | Longhand → shorthand | `margin-top…left`→`margin` | Yes (checks targets and `var()`) | No | A | `merge` |
| 12 | Duplicate declarations | Removes exact and overridden duplicates | Yes | No | A | `merge` |
| 13 | Empty rule removal | `.a{}` removed | Yes, though an empty rule could be a JS hook | Not visually | C | `discardEmpty` |
| 14 | Empty at-rule removal | `@media x{}` removed | Yes | No | C | `discardEmpty` |
| 15 | Adjacent rule merging | Merges neighbors with the same selector or declarations | Yes (cascade checked) | No | A | `merge.rules` |
| 16 | Duplicate selectors | Dedupes inside a selector list | Yes | No | S | `uniqueSelectors`, `minifySelectors` |
| 17 | Media query optimization | `(max-width : 10px)`→`(max-width:10px)` | Yes | No | S | `minifyParams` |
| 18 | Declaration ordering | Sorts declarations for gzip | Risky (shorthand/longhand order) | Yes | **Excluded** | Not offered (see §6) |
| 19 | Value normalization | Gradients, transforms, timing functions, `display`, `unicode-range`, `initial` | Yes | No | S | `minifyGradients`, `reduceTransforms`, `normalizeTimingFunctions`, `normalizeDisplayValues`, `normalizeUnicode`, `reduceInitial` |
| 20 | Custom property preservation | Leaves `--x` values untouched | — | — | On until Agg | `transformCustomProperties: false` |
| 21 | Source maps | Map output to input | — | — | **Excluded** | See §6 |
| 22 | AST-based optimization | Every step operates on a parsed tree | Yes | — | Always | PostCSS + cssnano |
| 23 | Browser-compatibility awareness | Only emits forms the targets support (alpha hex, `transparent`, `:is()`) | Yes | No | All levels | browserslist (`defaults`, project config, or setting) |
| 24 | Legacy CSS preservation | Keeps `*zoom`, `_height`, `progid:` filters | Yes | No | Always | Own printer keeps hack prefixes |
| 25 | Modern syntax preservation | Nesting, `@layer`, `@container`, `@scope`, `@property`, new units | Yes | No | Always | PostCSS parser + printer |
| + | `calc()` reduction | `calc(10px + 20px)`→`30px` | Yes | No | A | `calc` |
| + | Font value minification | `bold`→`700`, unquote safe families | Yes | No | S | `minifyFontValues` |
| + | `@charset` normalization | Single, only when needed | Yes | No | C | `normalizeCharset` |
| + | Overridden at-rules | Drops `@keyframes` overridden by a later one of the same name | Yes | No | A | `discardOverridden` |
| + | Identifier reduction | Renames `@keyframes` and counters | **No**: breaks names used from other files or JS | Yes | Agg | `reduceIdents`, `mergeIdents` |
| + | Unused at-rule removal | Removes `@keyframes`/`@font-face` unused *in this file* | **No** | Yes | Agg | `discardUnused` |
| + | `z-index` rebasing | `100, 200`→`1, 2` | **No**: breaks stacking against other files | Yes | Agg | `zindex` |
| + | Custom property value rewriting | Minifies colors and units inside `--x` | Text changes, which scripts may read | For scripts | Agg | `colormin`/`convertValues` with `transformCustomProperties` |
| + | Vendor prefix removal | Drops prefixes the targets do not need | Depends on targets | Yes | **Excluded** | Not in cssnano 10 (see §6) |

## 3. Technology selection

- **PostCSS for parsing.** It is the standard CSS AST in the JavaScript world. It handles nesting and every modern at-rule, keeps comments and raws, and reports syntax errors with line and column. That is what lets the extension refuse invalid input precisely.
- **cssnano 10 for optimization.** It is pure JavaScript (one bundle, every platform) and target-aware. Every transform can be switched off individually, which maps directly onto the user-facing toggles. In v10 it also refuses unknown options and moved configuration loading behind inline options, so passing inline options guarantees it never executes a workspace `cssnano.config.js`.
- **Not Lightning CSS.** It needs native binaries per platform, has no fine-grained switch per transform, and supports only minified or pretty output.
- **Not CSSO.** Not updated since 2023, and coarse-grained.
- **Not clean-css.** Its own tokenizer and its own formatter would duplicate the layout engine, and its levels do not map cleanly onto per-technique switches.
- **Own printer.** No existing tool prints *One Rule Per Line* or *Structured Media Query*, or a configurable mix of them. The printer is small (about 150 lines), works on the PostCSS tree, and only re-spaces outside strings, comments and escapes. Re-spacing never alters selector or value tokens (`spaceCombinators` only touches `>`, `+`, `~` at depth 0).
- **esbuild** bundles everything into one `dist/extension.js` (about 0.75 MB) for fast activation.

## 4. Architecture decisions

- Formatting (layout) and compression (optimization) are independent inputs of a single pipeline: parse → filter comments → optional cssnano → print → reparse check.
- The engine (`src/engine.ts`, `src/formatter`, `src/compressor`) has no `vscode` import, so it is unit-tested in plain Node.
- Presets are data (`mode`, `level`, `comments`, `overrides`). User presets live in user settings and are validated on read.
- Edits go through one `WorkspaceEdit`. That gives one undo step and works on unsaved documents. A document-version check prevents applying stale results.
- The preview is a webview with a strict CSP. It recomputes in the extension host, and it applies the exact text that was previewed.
- Commands use contributed menus (`editor/title`, `editor/context` submenu, `commandPalette` with `when` clauses), keybindings, configuration and a `walkthrough` for onboarding. All of these are native VS Code contribution points.

## 5. Risks and limitations

- Inputs above `performance.largeFileThresholdKB` (default 500 KB) run in a worker thread: the extension host stays responsive and Cancel terminates the worker. Smaller inputs run inline on the extension host thread; at that size a run takes well under a second (see the performance table in docs/TESTING.md). The worker bundle roughly doubles the VSIX payload (two ~0.75 MB bundles), an accepted cost.
- Aggressive transforms assume the file is self-contained.
- Browser-target defaults change as browserslist and caniuse-lite data update. Pin a query in settings for reproducible output.
- `getComputedStyle` serializes some equivalent values differently (see docs/TESTING.md). Rendering equivalence is verified with pixel comparison in those cases.

## 6. Features implemented and excluded

**Implemented:**

- Everything in the README feature list.
- All five layouts and all ten presets.
- The preview panel with sizes and savings.
- 23 optimizer toggles and three comment modes.
- Editor title button, context submenu, Command Palette commands, keyboard shortcuts.
- Format Document and Format Selection providers.
- Custom presets (save, rename, duplicate, delete with undo).
- Restore Defaults.
- Backups.
- Large-file progress with Cancel.
- Walkthrough.
- Release-notes notice after updates.

**Excluded, and why:**

- **SCSS and LESS.** Their syntax (`//` comments, `#{}` interpolation, mixins, maps, guards) is not CSS. The optimizer and the printer's one-line modes would break it (for example, a `//` comment swallowing the rest of a joined line).
- **Activity Bar sidebar and recent-operations view.** Optional in the brief. Left out to keep the UI light, since the title-bar menu and the panel already cover quick actions and presets.
- **Separate switches cssnano 10 does not expose separately.** "Zero values", "numbers" and "units" are one transform (`convertValues`), so they are one toggle, `numbersAndUnits`. Longhand merging and duplicate removal are one transform (`merge`).
- **Declaration sorting.** Removed from cssnano 10's presets, and it reorders declarations, which the brief asks to avoid.
- **Vendor-prefix removal.** cssnano 10 no longer includes autoprefixer.
- **Source maps.** The output replaces the source in the editor, so there is no separate output file to map.
- **Custom updater.** Marketplace updates are handled by VS Code. A home-made updater would need to download and run code, which the brief forbids.
- **Automatic minify-on-save.** Not requested as a default. Writing files automatically conflicts with "never overwrite without a valid user action".
