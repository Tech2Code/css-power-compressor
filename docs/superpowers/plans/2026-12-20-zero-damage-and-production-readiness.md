# Zero Code Damage & Production Readiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the gaps between CSS Power Compressor 2.0.2 and the "zero code damage" brief: every format proves it kept the code's meaning (and, for CSS/SCSS/Less, its exact spelling), every failure leaves the file untouched, and the extension ships with CI and Marketplace-grade docs.

**Architecture:** Keep the existing design (own CSS engine; Prettier, js-beautify, terser and html-minifier-terser for other languages, in a lazy bundle). Add a *verification layer*: after each format or minify, a language-specific check compares input and output (tokens, AST or parsed data) and throws, so the existing "error → nothing applied" path handles it. Fix the three confirmed bugs, harden untrusted workspaces, add CI.

**Tech Stack:** TypeScript 6, VS Code API ≥ 1.90, PostCSS 8 + cssnano 10, Prettier 3 standalone, js-beautify 2, terser 5, html-minifier-terser 7, mocha, @vscode/test-electron, puppeteer-core, esbuild. One proposed new runtime dependency: `yaml` (ISC, no dependencies) for YAML verification (Task 6), pending approval.

**Spec:** The user's brief "CSS Power Compressor – Complete Product Audit & Production Upgrade" (Phases 1–6), plus Part A of this document (the Phase 1 audit). Existing design docs: `ROADMAP.md`, `docs/ARCHITECTURE.md`, `docs/RESEARCH.md`, `docs/TESTING.md`.

---

# PART A — Phase 1 Audit (2026-12-20)

## A1. What was inspected and how

- All of `src/` (≈3,000 lines), `package.json`, `.vscodeignore`, `tsconfig.json`, `media/panel.*`, every doc in `docs/`, `ROADMAP.md`, git history (8 commits, tags `v2.0.0`, `v2.0.2`).
- **Baseline run on 2026-12-20:** `tsc` clean, `eslint` clean, **160/160 unit tests pass**. `npm audit --omit=dev` finds **0 vulnerabilities**. `npm audit` (dev included) finds 6 (1 low, 4 moderate, 1 high), all through `mocha → serialize-javascript`. Dev-only, never shipped. Integration (73), browser (41) and audit (16) suites were **not** re-run in this audit; docs say they passed at 2.0.1/2.0.2.
- **Behaviour probes** against the project's own installed libraries (results quoted in A4).
- Competitor check: web search plus existing `docs/RESEARCH.md`.

## A2. Existing vs missing features (against the brief's Phase 3 list)

| Brief item | Status in 2.0.2 | Evidence |
|---|---|---|
| Five CSS layouts (pretty, one-rule-per-line, structured media, minify, custom) | ✅ | `src/formatter/layouts.ts`, `printer.ts` |
| Presets, custom presets (save/rename/duplicate/delete with undo) | ✅ | `presets.ts`, `extension.ts` |
| Safe CSS optimization with 23 individual toggles, risky ones marked and off below Aggressive | ✅ | `compressor/optimizer.ts`, `toggleInfo.ts` |
| Formatting separate from optimization | ✅ for values. ⚠ Not for comments (bug F2) | `config/settings.ts:85-98` |
| JS, TS, JSX, TSX, JSON, JSONC, SCSS, Less, YAML, Markdown, HTML, EJS formatting | ✅ ⚠ SCSS/Less values rewritten (F1) | `languages/index.ts` |
| Minify CSS, JS, JSON, HTML, EJS | ✅ (no SCSS/Less/TS/JSX/YAML/MD minify, documented) | `languages/meta.ts` |
| EJS template protection | ✅ strong (tag list identical, end tags unchanged, script/style with EJS set aside) | `languages/ejs.ts` |
| Format Document / Selection, Minify Document / Selection | ✅ incl. selection-wholeness checks | `commands/run.ts`, `commands/code.ts` |
| CSS/JS inside HTML | ✅ | `languages/text.ts` `embeddedAt` |
| Live preview (CSS webview), diff before apply (other languages) | ✅ | `ui/panel.ts`, `confirmInDiff` |
| Size and savings | ✅ status bar and panel | `describeSavings` |
| Comment preservation controls | ✅ 3 modes + regex patterns | `engine.ts` |
| Large files: worker thread, Cancel, size confirm | ✅ | `utils/workerRun.ts` |
| Shortcuts, context menu, editor-title button, walkthrough | ✅ | `package.json` |
| Undo/redo | ✅ one `WorkspaceEdit` per run, document-version check | `applyText` |
| Errors with location + "Go to Error" | ✅ ⚠ pops up on every format-on-save (F5) | `reportError` |
| Project config (`.prettierrc`) | ⚠ JSON only; a YAML `.prettierrc` is silently ignored (F7) | `projectPrettierConfig` |
| Logging / diagnostics channel | ❌ none | — |
| **Semantic verification after formatting other languages** | ❌ none except EJS/tag checks (F3) | — |
| CI/CD | ❌ no `.github/` | — |
| README screenshots | ❌ 0 images | `README.md` |

**Conclusion:** the feature list is essentially complete. What is missing is *proof* that formatting other languages is harmless, plus three confirmed bugs. That is why this plan has no new features: only verification, fixes, hardening and release work.

## A3. Competitor comparison

| | CSS Power Compressor 2.0.2 | Prettier – Code formatter (esbenp) | js-beautify for VS Code (HookyQR) | MinifyAll | VS Code built-in formatters |
|---|---|---|---|---|---|
| Maintained | Yes | Yes | Last release 1.5.0, Dec 2019; reported broken on `?.`/`??` | Project says it is looking for maintainers | Yes |
| Formats | 13 languages | Many | JS, JSON, CSS, Sass, HTML | — | CSS, SCSS, Less, HTML, JSON, JS/TS |
| Minifies | CSS, JS, JSON, HTML, EJS | No | No | Many types | No |
| Compact CSS layouts (one-rule-per-line, structured media) | **Yes (unique)** | No | No | No | No |
| Per-transform optimizer toggles, risky ones flagged | **Yes** | — | — | Few options | — |
| Preview / diff before apply | **Yes** | No | No | No | No |
| EJS template safety | **Yes** | No (no EJS) | Partial | No | No |
| Project config | JSON `.prettierrc` only | All Prettier configs, `.editorconfig`, `.prettierignore` | `.jsbeautifyrc` | — | VS Code settings |
| Proves output is equivalent | CSS: re-parse only | Internal `--debug-check` exists, off in the editor | No | No | No |

Install counts could not be verified for 2026; the only number found was the `csso` extension at ~2.7k installs. **The opening:** no maintained extension combines safe minification, compact CSS layouts and preview. Prettier is the formatting standard, and this extension cannot beat it on breadth. It wins by being *verifiably safe* and by doing CSS layouts and minification. Recommendation: lead the Marketplace page with "never changes your code's meaning: every result is checked before it is applied". Tasks 2–8 make that claim true.

## A4. Findings, ranked (correctness > security > data integrity > UX > readiness)

| # | Severity | Finding | Evidence | Task |
|---|---|---|---|---|
| F1 | **High** | SCSS and Less formatting rewrites values, breaking the brief's rule 3 | Probe: `.a{margin:0.50px 0PX;color:#FF0000;width:10.0em;b:1E3;c:+.5}` → `margin: 0.5px 0px; color: #ff0000; width: 10em; b: 1e3; c: +0.5` | 4 |
| F2 | **High** | **Format** (CSS), **One Rule Per Line**, **Structured** and **Custom Formatting** strip comments when `comments.mode` is `preserveImportant`/`removeAll`. The setting's own description says "Formatting never removes comments" | Presets carry no `comments` (`presets.ts:11-13`, `extension.ts:61,65`), so `buildOptions` falls back to the setting. Probe: `/* keep me */ .a{color:red /* note */}` formatted with `removeAll` → `.a {\n  color: red;\n}` | 1 |
| F3 | **High** | Prettier, js-beautify and terser output is never checked for equivalence. Only parse errors, EJS tag identity and a sorted tag-name multiset are checked. A formatter bug would be applied silently | `languages/index.ts` `formatCode`, `minifyJavaScript` | 3, 5, 6, 7, 8 |
| F4 | Medium | The CSS printer (own code) is only checked for "output parses". A dropped or reordered declaration that still parses would pass | `engine.ts:110-114` | 2 |
| F5 | Medium | Format-on-save with a syntax error shows an error notification on every save, and there is no output channel for diagnosis | `registerCodeFormatting` → `reportError` → `showErrorMessage` | 9 |
| F6 | Medium (security hardening) | In an untrusted workspace, workspace settings still apply `comments.preservePatterns`, which are user regexes run on the extension host thread, so a catastrophic-backtracking pattern hangs it. `browserslist` queries also apply | `package.json` `capabilities.untrustedWorkspaces` has no `restrictedConfigurations` | 10 |
| F7 | Medium | A `.prettierrc` written in YAML (common) fails `JSON.parse` and is silently ignored, so output differs from the project's Prettier with no notice | `code.ts:35-69` | 11 |
| F8 | Low (needs your decision, see D2) | JS/TS formatting changes literal spelling but not value: `'it\'s'` → `"it's"`, `0XFF` → `0xff`, `1.50` → `1.5`. Markdown: `*` → `-`, `*em*` → `_em_`. YAML: `'x'` → `"x"`. Terser drops `debugger;` statements, and this is not disclosed | Probes | 12 (docs) |
| F9 | Low | CSS formatting collapses whitespace inside custom property values (`--x:   2px    3px` → `--x: 2px 3px`). Scripts reading the value with `getPropertyValue()` see different text | Probe | 2 (documented limit) |
| F10 | Readiness | No CI; no README screenshots; tag `v2.0.1` missing; 6 dev-only advisories; this extension registers a formatter for JSON/TS/MD/YAML, so users with Prettier or the built-ins get VS Code's "multiple formatters" prompt | `ls .github` fails, `grep '!\['` = 0 | 13, 14 |

**Checked and fine:**
- No network access, telemetry or `child_process` anywhere in `src/`.
- The webview has a strict CSP and nonce, uses no `innerHTML`, validates every message, and has labelled controls with `aria-live` and `role=alert`.
- Backup file names are sanitized and kept in `globalStorage`.
- cssnano always gets inline options, so no config file executes.
- browserslist config is read only in trusted workspaces.
- Prettier configs are read as JSON, never executed.
- Unsupported languages are refused: commands are gated by `when` clauses, and `activeCssEditor` refuses non-CSS files.
- Undo/redo works because each run is one `WorkspaceEdit`.
- Probes: terser leaves `typeof module == "undefined"` and getter side effects intact, and parses ESM in script mode.

## A5. Decisions needed before implementation

- **D1 (F2):** Format-only presets (Readable, One Rule Per Line, Structured, Custom Formatting, the Format command) will **always keep comments**. Removing comments stays available through compress presets and the panel's explicit Comments control. Side effect: *Preserve Everything* becomes identical to *Readable*. Its id is kept, because `defaultPreset` settings reference it. **Recommended: yes.**
- **D2 (F8):** For JS/TS/JSON/YAML/Markdown, "preserve" means **same meaning, verified by AST or parsed data**, not same spelling. Prettier's quote and number normalization is accepted and disclosed. Restoring original spelling there would mean fighting Prettier token by token, and its JS string escaping makes that unsafe. CSS, SCSS and Less keep exact value spelling (Tasks 2 and 4). **Recommended: yes.**
- **D3:** Add the runtime dependency `yaml` (ISC license, zero dependencies) to verify YAML formatting and to read YAML `.prettierrc` files. The alternative is no YAML verification. **Recommended: add it.**
- **D4:** ROADMAP phases 3–4 (template comments, AI comments) are **out of scope** for this plan. They are features; this plan is about safety and readiness.
- **D5:** The minify gaps (SCSS/Less/TS/JSX/YAML/Markdown) stay out, as documented in `docs/RESEARCH.md` §6. TS/JSX need a compile step, and SCSS `//` comments break single-line output.

## A6. Testing strategy (applies to every task)

| Layer | What | Command | Exists? |
|---|---|---|---|
| Unit | Engine, printer, verification functions, per-language format/minify | `npm run compile && npm run test:unit` | Yes (160) |
| Corpus matrix (new, Task 0) | Every operation × every language × {empty, tiny, normal, 100 KB, ≥1 MB, minified, malformed, Unicode/BOM, CRLF}: no throw except intended refusals, idempotent format, verification passes, failure returns no output | `npm run test:corpus` | New |
| Integration (real VS Code) | Commands, menus, providers, undo, diff Apply/Discard, settings | `npm run bundle && npm run test:integration` | Yes (73) |
| Browser render | CSS computed style and pixels; HTML/EJS rendered DOM before/after | `npm run test:browser` | Yes (41) |
| Selection sweeps | Every selection of the fixtures | `npm run test:audit` | Yes (16) |
| Perf | Timings on large inputs | `npm run perf` | Yes |

**Full regression gate after every task:** `npm run compile && npm run lint && npm run test:unit && npm run test:corpus && npm run bundle && npm run test:integration`. Before a release, also run `npm run test:browser`, `npm run test:audit`, `npm run perf` and `npm run package`. A failing test is never skipped or deleted. Stop and report it.

---

# PART B — Implementation Plan

## Global Constraints

- Extension id `csspowertools.css-power-compressor`, settings prefix `cssPowerCompressor.*` and every existing setting key and preset id stay unchanged.
- `engines.vscode` stays `^1.90.0`; `@types/vscode` stays `1.90.0`.
- Fully offline: no network calls, no telemetry, never send source code anywhere.
- No new runtime dependency except `yaml` (Task 6, only if D3 is approved). Every dependency must be MIT/ISC/BSD/Apache-2.0, and `npm run package` regenerates `THIRD-PARTY-NOTICES.txt`.
- Every verification failure throws and leaves the document untouched. Messages start with "Safety check failed:" and end with "Your file was left unchanged." (`reportError` already appends the second part).
- The engine (`src/engine.ts`, `src/formatter/`, `src/compressor/`) must not import `vscode`.
- Verification code for other languages lives in the lazy bundle (`src/languages/`), never in `dist/extension.js`.
- One logical change per commit; update `CHANGELOG.md` (Unreleased → 2.1.0) in the task that changes behaviour.

## Review Focus

1. **CRLF documents.** Verification must compare LF-normalized text, or every Windows file fails the check. → Task 0 corpus includes CRLF variants of every fixture.
2. **UTF-8 BOM and non-BMP Unicode** (emoji, `\u{1F600}` escapes, RTL text). Token and AST comparisons must not split surrogate pairs or treat the BOM as a token. → Task 0 corpus Unicode/BOM case.
3. **YAML with custom tags and several documents** (CloudFormation `!Ref`, `---` separators, anchors). Verification must not refuse valid files. → Task 6 tests.
4. **JS edge syntax:** a hashbang line, JSX inside `.js`, TS decorators, a regex vs division `/`. AST comparison must pass and must not mis-tokenize. → Task 5 tests.
5. **Non-JS `<script>` in HTML** (`type="application/ld+json"`, `type="text/template"` holding markup). The markup signature must treat their bodies as raw text, not as tags. → Task 8 tests.

---

### Task 0: Corpus matrix harness (regression net for everything after)

**Files:**
- Create: `tests/corpus/corpus.test.ts`
- Modify: `package.json` (script `"test:corpus": "mocha --timeout 600000 \"out/tests/corpus/**/*.test.js\""`)
- Uses: `playground/large/*`, `tests/fixtures/**`

**Interfaces:**
- Consumes: `transform` (`src/engine.ts`), `formatCode`, `minifyCode` (`src/languages/index.ts`), `builtInLayout`.
- Produces: `corpusCases(): { name: string; language: CodeLanguage | 'css'; text: string }[]`, exported for Tasks 2–8 to extend with assertions.

- [ ] **Step 1: Write the matrix.** For each language, build the variants: the fixture; `''`; a one-line tiny sample; the `playground/large` file; that file repeated until ≥ 1 MB (`.css`, `.js`, `.json`, `.html` only, to bound the run time); its own minified form (where minify exists); a CRLF copy; a copy with a BOM and `"héllo 😀 مرحبا"` in a string or comment; and a truncated copy (first 60% of the text) as the malformed case. Assertions, for each case:
  - `format(x)` either returns a string or throws an Error. Never anything else, never a hang.
  - If it returns, `format(format(x)) === format(x)` (idempotent).
  - Truncated cases must throw (or return output that re-parses), and must never return `''` for non-empty input.
  - CSS: `transform(x, {level: 'none', comments: 'preserveAll'})` output contains every `/*` comment of the input.
- [ ] **Step 2: Run it.** `npm run compile && npm run test:corpus`. Expected: passes, *except* the known bugs F1/F2, which have no assertion yet. **If any idempotency or crash case fails, stop and report it to the user with the case name.** It is a new finding: do not skip it.
- [ ] **Step 3: Commit** `test: add corpus matrix over every language, size and edge input`.

### Task 1: Format-only presets always keep comments (F2, decision D1)

**Files:**
- Modify: `src/presets.ts:11-13` (add `comments: 'preserveAll'` to `readable`, `oneRulePerLine`, `structured`)
- Modify: `src/extension.ts:61,65` (the `format` and `customFormat` presets get `comments: 'preserveAll'`)
- Modify: `package.json` (descriptions of `comments.mode` and the `preserveEverything` enum: say that format presets always keep comments)
- Test: `tests/unit/engine.test.ts`, `tests/integration/extension.test.ts`

- [ ] **Step 1: Failing tests.**
  - Unit `every format-only built-in preset keeps comments`: `BUILT_IN_PRESETS.filter(p => p.level === 'none' && p.id !== 'custom').every(p => p.comments === 'preserveAll')`.
  - Integration `Format keeps comments even when comments.mode is removeAll`: set `cssPowerCompressor.comments.mode` = `removeAll`, open `/* keep me */\n.a{color:red /* note */}`, run `cssPowerCompressor.format`, assert the document contains `/* keep me */` and `/* note */`. Do the same for `oneRulePerLine`, `structured` and `customFormat`. Reset the setting afterwards.
- [ ] **Step 2: Run them.** Expected: FAIL (comments removed).
- [ ] **Step 3: Implement** the four preset edits above. The `custom` preset (level comes from settings) keeps following `comments.mode`, because it may optimize.
- [ ] **Step 4: Run** unit + integration. Expected: PASS. Run the full gate.
- [ ] **Step 5: Commit** `fix: never remove comments when only formatting CSS` with a CHANGELOG entry under "Changed".

### Task 2: CSS layout guard — the printer may change only whitespace and optional `;` (F4, F9)

**Files:**
- Modify: `src/formatter/scan.ts` (add `layoutTokens`)
- Modify: `src/engine.ts:109-114` (assert when `level === 'none'`)
- Test: `tests/unit/scan.test.ts`, `tests/unit/engine.test.ts`
- Docs: `docs/FORMATTING-GUIDE.md` (custom property whitespace limitation, F9)

**Interfaces:**
- Produces: `layoutTokens(css: string): string[]` in `src/formatter/scan.ts`.

- [ ] **Step 1: Failing tests.**
  - `layoutTokens('.a  >  .b{color:red;}')` deep-equals `layoutTokens('.a>.b {\n  color: red\n}')`.
  - `layoutTokens('.a .b{}')` does **not** equal `layoutTokens('.a.b{}')`: whitespace between two word tokens is significant.
  - `layoutTokens('a{content:"x  y"}')` keeps `"x  y"` as one token.
  - Escapes: `layoutTokens('.\\31 23{}')` keeps `\\31 ` as one token (it uses `opaqueEnd`).
  - Comments: `/*x*/` and `/* x */` normalize to the same token, and so do `/*!x*/` and `/*! x */`.
  - Engine: a test that monkey-patches nothing but calls an exported `assertSameLayoutTokens(before, after)` with a dropped declaration must throw `Safety check failed`.
- [ ] **Step 2: Run them.** Expected: FAIL (function missing).
- [ ] **Step 3: Implement `layoutTokens`.** Walk the string with `opaqueEnd` for strings, comments and escapes. Emit words (runs of non-space, non-punctuation characters) and single punctuation characters. Emit a `' '` token only for a whitespace run that sits between two non-punctuation tokens. Punctuation where surrounding whitespace is ignored: `{ } ( ) ; : , > + ~ !`. Then drop every `;` directly before `}` or at the end. Normalize comment tokens to `/*` + inner text trimmed (after a leading `!`, also trimmed) + `*/`.
  - The guard must never fail on valid layout changes. It may miss a bug that only alters whitespace around punctuation; that is accepted.
  - Add `export function assertSameLayoutTokens(before: string, after: string): void` in `engine.ts`. In `transform`, when `opts.level === 'none'`, call it with `root.toString()` (the tree after comment filtering, before printing) and `output`. The message must be exactly `Safety check failed: formatting would change more than whitespace, so nothing was changed.`
- [ ] **Step 4: Run** unit + corpus (CSS cases now also exercise the guard: no false positives on `large.css`, `modern.css` or the Bootstrap/Bulma cases in browser tests). Expected: PASS. Full gate.
- [ ] **Step 5: Commit** `feat: verify that CSS formatting changes only whitespace`.

### Task 3: Shared verification module for other languages

**Files:**
- Create: `src/languages/verify.ts`
- Modify: `src/languages/index.ts` (call it from `formatCode`, `formatLines` and `minifyCode`)
- Test: `tests/unit/verify.test.ts`

**Interfaces:**
- Produces, in `src/languages/verify.ts`:
  - `export class SafetyError extends Error` with `name = 'SafetyError'` and the message prefix `Safety check failed: `.
  - `export async function verifyFormat(before: string, after: string, language: CodeLanguage): Promise<void>`: a switch over every `CodeLanguage`, with a `never` default. Tasks 4–8 fill in their cases. Until then a case is `return` with `// verified in Task N`.
  - `export async function verifyMinify(before: string, after: string, language: CodeLanguage): Promise<void>`: same structure.
- Wiring: `formatCode` calls `verifyFormat(text, result, language)` before returning. `formatLines` rebuilds the whole text with its `LineEdit` and verifies the whole file. `minifyCode` calls `verifyMinify`. Both compare LF-normalized text.

- [ ] **Step 1: Failing test:** `verifyFormat` exists and resolves for identical input in every language; an unknown language is a compile error.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the module and the wiring.
- [ ] **Step 4: Run** unit + corpus. Expected: PASS (no checks yet). Full gate.
- [ ] **Step 5: Commit** `refactor: route every format and minify through a verification step`.

### Task 4: SCSS and Less keep the spelling of every value (F1)

**Files:**
- Modify: `src/languages/verify.ts` (add `restoreCssTokens`), `src/languages/index.ts` (`formatCode` and `formatLines` apply it to `scss`/`less` output before verification)
- Test: `tests/unit/languages.test.ts`

**Interfaces:**
- Produces: `restoreCssTokens(original: string, formatted: string): string`. It returns `formatted` with each changed-but-equivalent token replaced by its original spelling, and throws `SafetyError` on any other difference.

- [ ] **Step 1: Failing tests.**
  - `formatCode('.a{margin:0.50px 0PX;color:#FF0000;width:10.0em;b:1E3;c:+.5}\n', 'scss', opts)` contains `margin: 0.50px 0PX;`, `color: #FF0000;`, `width: 10.0em;`, `b: 1E3;`, `c: +.5;`.
  - Less: `.a{margin:0.50px;color:#FF0000; .m(); @x: ~"a  b";}` keeps `0.50px`, `#FF0000` and `~"a  b"`.
  - Quotes: `.a{content:'x'}` in SCSS stays `'x'`.
  - `restoreCssTokens('.a{color:red}', '.a {\n  color: blue;\n}')` throws `SafetyError`.
- [ ] **Step 2: Run.** Expected: FAIL (Prettier normalized the values).
- [ ] **Step 3: Implement.** Tokenize both texts, skipping whitespace. Token kinds:
  - strings and `/* */` / `//` comments (use `opaqueEnd`; `//` only where `balanceLines` already treats it as a comment);
  - numbers `/[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?[a-z%]*/i`;
  - hashes `#[\w-]+`;
  - words;
  - single punctuation characters.

  Walk both lists in step. Equal tokens pass. These pairs are replaced in `formatted` by the original spelling:
  - numbers with an equal numeric value and the same unit ignoring case;
  - hashes equal ignoring case;
  - strings with equal content and different quotes;
  - words equal ignoring case (`!IMPORTANT`).

  A `;` present only in `formatted`, right before `}`, is allowed. Anything else throws `SafetyError('Safety check failed: the SCSS formatter would change code, so nothing was changed.')` (the label follows the language).
- [ ] **Step 4: Run** unit, then corpus on `playground/large/large.scss` and `large.less`. They **must format without refusal**. If they refuse, inspect the differing token pair. If it is equivalent, add it to the allowed list with a test; if it is not, it is a real Prettier change to report to the user. Full gate.
- [ ] **Step 5: Commit** `fix: keep the original spelling of SCSS and Less values when formatting`, with a CHANGELOG entry.

### Task 5: JS/TS/JSX/TSX — AST equivalence after format, valid syntax after minify

**Files:**
- Modify: `src/languages/verify.ts` (cases `javascript`, `javascriptreact`, `typescript`, `typescriptreact`)
- Test: `tests/unit/verify.test.ts`

**Interfaces:**
- Produces: `normalizedAst(code: string, parser: 'babel' | 'typescript'): Promise<unknown>`, using the Prettier parser plugins already imported in `index.ts`.

- [ ] **Step 1: Failing tests.**
  - `verifyFormat("const a='it\\'s'", 'const a = "it\'s";\n', 'javascript')` resolves (D2: same meaning).
  - `verifyFormat('a = b + c', 'a = b - c', 'javascript')` rejects with `SafetyError`.
  - It resolves for each of: a hashbang `#!/usr/bin/env node\nlet x=1`; JSX in `.js` (`const e=<div a="1"/>`); a TS decorator `@d class A{}`; `const r = /a\/b/g, q = a / b / c;`.
  - `verifyMinify('let x=1', 'let x=', 'javascript')` rejects.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Parse both texts. Deep-copy the AST, dropping the keys `start`, `end`, `loc`, `range`, `extra`, `comments`, `leadingComments`, `trailingComments`, `innerComments`, `tokens`. Compare with `util.isDeepStrictEqual`. Comments are compared separately: the ordered list of comment `value`s, each trimmed, must be equal. For minify: parse the output with the same parser, and throw `SafetyError` if it does not parse.
- [ ] **Step 4: Run** unit + corpus (`large.js` / `.ts` / `.jsx` / `.tsx` and the 1 MB JS must pass; record the extra time in `docs/TESTING.md` if it is above 20%). Full gate.
- [ ] **Step 5: Commit** `feat: verify JavaScript and TypeScript formatting by AST comparison`.

### Task 6: JSON, JSONC and YAML verification (D3: adds `yaml`)

**Files:**
- Modify: `src/languages/index.ts` (move the token line-up check out of `formatJsonRange` into `verify.ts` as `assertSameJsonTokens(a, b)` and use it from both places), `src/languages/verify.ts` (cases `json`, `jsonc`, `yaml`), `package.json` (`"yaml": "^2"`)
- Test: `tests/unit/verify.test.ts`

- [ ] **Step 1: Failing tests.**
  - JSON: `verifyFormat('{"a":1.50}', '{ "a": 1.5 }', 'json')` rejects, because number spelling must stay in JSON (big numbers and precision). `verifyFormat('{"a":1}', '{\n  "a": 1\n}\n', 'json')` resolves.
  - JSONC: an added trailing comma is allowed only when `hasTrailingComma(before)` (existing rule).
  - YAML: `verifyFormat("a: 'x'\n", 'a: "x"\n', 'yaml')` resolves. `verifyFormat('a: 1\n', 'a: "1"\n', 'yaml')` rejects (number → string). A multi-document file with `!Ref Foo` and an anchor/alias resolves when unchanged in meaning.
  - `verifyMinify` for JSON: equal tokens.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** JSON/JSONC use `assertSameJsonTokens` with the existing `same()` rule tightened to exact text for numbers. Check whether Prettier changes JSON numbers; if it does, numbers must be restored or refused, never accepted. YAML: `parseAllDocuments(text)` for both; any `doc.errors` on the input → skip verification only if Prettier itself parsed it (log why); any on the output → reject. Compare `docs.map(d => d.toJS({ maxAliasCount: -1 }))` with `isDeepStrictEqual`, and compare the ordered list of `#` comment texts. Unknown tags (`!Ref`) produce warnings, not errors, so they pass.
- [ ] **Step 4: Run** unit + corpus (`large.json`, `large.jsonc`, `large.yaml`, 1 MB JSON). Run `npm run package` and confirm `THIRD-PARTY-NOTICES.txt` now lists `yaml` (ISC). Full gate.
- [ ] **Step 5: Commit** `feat: verify JSON and YAML formatting by token and data comparison`.

### Task 7: Markdown verification (no new dependency)

**Files:** `src/languages/verify.ts` (case `markdown`); test `tests/unit/verify.test.ts`

- [ ] **Step 1: Failing tests.**
  - `verifyFormat('* a\n* b\n\n*em*\n', '- a\n- b\n\n_em_\n', 'markdown')` resolves.
  - Changing the text inside a fenced code block rejects.
  - Dropping a list item rejects.
  - A trailing-two-spaces hard break turned into nothing rejects.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** with `markdown.parsers.markdown.parse` (the mdast tree from Prettier's bundled remark). Strip `position` and compare with `isDeepStrictEqual`.
- [ ] **Step 4: Run** unit + corpus (`large.md`). Full gate.
- [ ] **Step 5: Commit** `feat: verify Markdown formatting by syntax-tree comparison`.

### Task 8: HTML/EJS — ordered structure check (F3, F4-for-markup)

**Files:** `src/languages/text.ts` (add `markupSignature`), `src/languages/verify.ts` (cases `html`, `ejs`); test `tests/unit/verify.test.ts`

**Interfaces:**
- Produces: `markupSignature(html: string, ejs: boolean, withAttributes: boolean): string[]`. It returns the tokens from the existing `tokenize` **in order**: tag names with `/` for end tags, plus the attributes sorted and with whitespace collapsed when `withAttributes`, EJS tags verbatim, raw-element bodies (`script`, `style`, `pre`, `textarea`) verbatim when `withAttributes`, and text runs with whitespace collapsed (empty runs dropped).

- [ ] **Step 1: Failing tests.**
  - Format: swapping two sibling elements rejects (the current sorted `tagSignature` would accept it).
  - Changing an attribute value rejects.
  - js-beautify output for `tests/fixtures/markup/*.html` and `.ejs` resolves.
  - `<script type="application/ld+json">{"a":"<b>"}</script>` resolves: its `<b>` is not a tag.
  - Minify: compare names only (attributes may lose quotes or boolean values); reordering rejects.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Format compares `markupSignature(..., true)`; minify compares `markupSignature(..., false)` without text runs, since inline CSS/JS are minified and validated by their own paths. With `joinPreformattedLines` on, compare `pre`/`textarea` bodies with whitespace collapsed (the user opted into that change).
  - **Note:** `tagSignature` is sorted today. Keep it as it is for its current callers, and add the ordered check next to it. If an existing test shows the order legitimately changes (EJS set-asides), report it before relaxing anything.
- [ ] **Step 4: Run** unit, corpus (`large.html`, `large.ejs`, `edge.html`) and `npm run test:browser` (rendering equivalence). Full gate.
- [ ] **Step 5: Commit** `feat: verify HTML and EJS formatting keeps element order, attributes and text`.

### Task 9: Quiet format-on-save errors + output channel (F5)

**Files:** `src/commands/run.ts` (`reportError` gains an `interactive: boolean` parameter, default `true`; add a module-level `log = vscode.window.createOutputChannel('CSS Power Compressor', { log: true })`, created on first use and disposed in `deactivate`), `src/commands/code.ts` and `src/commands/run.ts` providers (`cssFormatEdits`, both code providers) pass `interactive: false`; test `tests/integration/extension.test.ts`

- [ ] **Step 1: Failing integration test:** `Format Document on a broken file shows no error notification`. Stub `vscode.window.showErrorMessage` and count calls. Run `editor.action.formatDocument` on `tests/fixtures/workspace/broken.js` with this extension as the default formatter. Assert 0 calls, and assert the document is unchanged.
- [ ] **Step 2: Run.** Expected: FAIL (1 call).
- [ ] **Step 3: Implement.** Non-interactive errors go to `log.error(...)` and to a 6 s status-bar message: `CSS Power Compressor: could not format (see Output › CSS Power Compressor)`. Every error, interactive or not, is also logged, without file contents (path and message only). Commands keep the dialog with Go to Error.
- [ ] **Step 4: Run** integration. Full gate.
- [ ] **Step 5: Commit** `fix: report format-on-save errors in the status bar and output, not as pop-ups`.

### Task 10: Untrusted-workspace hardening (F6)

**Files:** `package.json` (`capabilities.untrustedWorkspaces.restrictedConfigurations: ["cssPowerCompressor.comments.preservePatterns", "cssPowerCompressor.browserslist"]`, plus a description update); test `tests/unit/compat.test.ts`

- [ ] **Step 1: Failing unit test:** read `package.json` and assert that `restrictedConfigurations` contains exactly those two keys.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the manifest change. VS Code then ignores workspace values of those keys in Restricted Mode.
- [ ] **Step 4: Run** unit. Manual check, recorded in `docs/TESTING.md`: open the playground in Restricted Mode with a workspace `preservePatterns` of `["(a+)+$"]` and confirm it is ignored. Full gate.
- [ ] **Step 5: Commit** `security: ignore workspace comment patterns and browserslist in Restricted Mode`.

### Task 11: Read YAML Prettier configs (F7; needs Task 6's `yaml`)

**Files:** `src/commands/code.ts:35-69` (`projectPrettierConfig` also reads `.prettierrc.yaml` and `.prettierrc.yml`, and parses `.prettierrc` as YAML when JSON fails); test `tests/integration/extension.test.ts` with a new fixture `tests/fixtures/workspace/prettier-yaml/.prettierrc` (`singleQuote: true`) and `src/a.js`

- [ ] **Step 1: Failing integration test:** formatting `prettier-yaml/src/a.js` containing `const a = "x"` yields `const a = 'x';`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Import `yaml` lazily: it must not land in `dist/extension.js`. Expose `parseYamlConfig(text: string): unknown` from the languages bundle and call it through `loadLanguages()`. JS/TOML configs stay ignored (they would execute code). A config that fails to parse is logged to the output channel (Task 9), not silently skipped.
- [ ] **Step 4: Run** integration. Check `dist/extension.js` size is unchanged ±1%. Full gate.
- [ ] **Step 5: Commit** `feat: read YAML Prettier configs`.

### Task 12: Disclosures and limitations (F8, F9, F10 formatter prompt)

**Files:** `README.md`, `docs/COMPRESSION-GUIDE.md`, `docs/FORMATTING-GUIDE.md`, `docs/FAQ.md`, `docs/ARCHITECTURE.md` (Safety design table: one row per verification), `ROADMAP.md`, `CHANGELOG.md`

- [ ] **Step 1: Write** a "What is checked before anything is applied" table: one row per language, saying which check and what it proves. Add a "Known limitations" list:
  - Prettier normalizes JS/TS quote style and number spelling, and Markdown/YAML markers (meaning verified, D2);
  - terser removes `debugger;` statements;
  - custom property inner whitespace is collapsed by CSS formatting;
  - YAML/Markdown have no Format Selection;
  - the minify scope (D5).

  Add a "Choosing the default formatter" section explaining VS Code's prompt when Prettier or the built-ins are also installed, with the `editor.defaultFormatter` snippet per language.
- [ ] **Step 2: Verify** that every claim matches the code: grep each setting key and command id mentioned and confirm it exists in `package.json`.
- [ ] **Step 3: Commit** `docs: document the safety checks and known limitations`.

### Task 13: CI and dev-dependency hygiene (F10)

**Files:** create `.github/workflows/ci.yml`; modify `package.json` devDependencies (bump `mocha` to the version that clears the `serialize-javascript` advisory)

- [ ] **Step 1: Workflow.** Run on push and pull requests to `main`/`development`. Matrix `ubuntu-latest` and `windows-latest`, Node 20. Steps: `npm ci`, `npm run compile`, `npm run lint`, `npm run test:unit`, `npm run test:corpus`, `npm run bundle`, `npm run test:integration` (on Linux under `xvfb-run -a`), `npm audit --omit=dev --audit-level=low`, `npx vsce package --no-dependencies --out dist/` with the VSIX uploaded as an artifact. Browser and audit suites run in a separate manual `workflow_dispatch` job: they need Chrome and take ~30 min.
- [ ] **Step 2: Verify locally** that `npm audit` reports 0 vulnerabilities after the bump and the full gate is green. Push the branch (only when the user asks) and confirm both matrix jobs pass.
- [ ] **Step 3: Commit** `ci: build, lint, test and package on Linux and Windows`.

### Task 14: Release 2.1.0 readiness

**Files:** `package.json` (`version: 2.1.0`), `CHANGELOG.md`, `README.md` (screenshots under `media/screenshots/`, referenced by HTTPS GitHub raw URLs as vsce requires), `ROADMAP.md`

- [ ] **Step 1: Screenshots/GIF**, captured by the user: the action menu, the preview panel with savings, a diff preview, and the structured media layout. Alt text describes each one.
- [ ] **Step 2: Clean-install check.** `npm run package`, install the VSIX into a fresh VS Code profile (`code --profile cpc-test --install-extension dist/css-power-compressor-2.1.0.vsix`), and run the README quick-start by hand on `playground/`: format, minify, preview, undo. Record the result in `docs/TESTING.md`.
- [ ] **Step 3: Full release gate:** the full regression gate plus `test:browser`, `test:audit` and `perf`. Every result goes in the release notes, including any failure.
- [ ] **Step 4: Commit** `chore: release 2.1.0`. Tagging, pushing and `vsce publish` happen only on the user's explicit go-ahead. Also offer to create the missing `v2.0.1` tag at commit `847ef7c`.

---

## Checklist (kept up to date during execution)

| Task | Status | Tests | Notes |
|---|---|---|---|
| 0 Corpus matrix | ⚪ pending | | |
| 1 Comments kept when formatting | ⚪ pending | | needs D1 |
| 2 CSS layout guard | ⚪ pending | | |
| 3 Verification module | ⚪ pending | | |
| 4 SCSS/Less spelling | ⚪ pending | | |
| 5 JS/TS AST check | ⚪ pending | | needs D2 |
| 6 JSON/YAML check | ⚪ pending | | needs D3 |
| 7 Markdown check | ⚪ pending | | |
| 8 HTML/EJS ordered check | ⚪ pending | | |
| 9 Quiet provider errors + log | ⚪ pending | | |
| 10 Restricted Mode hardening | ⚪ pending | | |
| 11 YAML Prettier config | ⚪ pending | | after 6 |
| 12 Docs & limitations | ⚪ pending | | |
| 13 CI | ⚪ pending | | |
| 14 Release 2.1.0 | ⚪ pending | | user publishes |
