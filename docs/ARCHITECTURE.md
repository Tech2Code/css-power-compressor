# Architecture

## Module map

```text
src/
├── extension.ts         Activation: registers commands, the action menu, preset management, docs,
│                        backups, Format Document/Selection providers, welcome/update notice.
├── engine.ts            transform(): parse → comments → optimize → print → reparse check.
│                        CssParseError (line/column), comment-pattern compilation.
├── types.ts             FormatMode, OptimizationLevel, CommentMode, Layout, Preset, OPTIMIZER_TOGGLES.
├── presets.ts           Built-in presets; validation of user presets read from settings.
├── formatter/
│   ├── layouts.ts       The four built-in layouts as Layout objects.
│   ├── printer.ts       Prints a PostCSS tree with a Layout (whitespace and optional ';' only).
│   └── scan.ts          String/comment/escape-aware helpers: collapseWhitespace, splitTopLevel,
│                        spaceCombinators, opaqueEnd.
├── compressor/
│   ├── optimizer.ts     Level → toggles → inline cssnano 10 options; runs cssnano on the tree.
│   └── toggleInfo.ts    Labels, groups and descriptions of the toggles (panel and docs).
├── commands/run.ts      Target (document or selection), adaptOutput (indent, EOL), compute (progress,
│                        size limits, worker for large inputs), applyText (version check, backup,
│                        WorkspaceEdit), errors.
├── worker.ts            Worker-thread entry (bundled as dist/worker.js): runs transform() off the
│                        extension host thread.
├── config/settings.ts   Reads settings into TransformOptions; saves user presets; restores defaults.
├── ui/panel.ts          Preview webview: HTML with CSP + nonce, message validation, apply/copy/reset/save.
├── utils/backup.ts      Backups in globalStorage, newest 20 kept.
└── utils/workerRun.ts   Starts the worker, maps its errors back (CssParseError keeps line/column),
                         terminates it on Cancel.
media/                   icon.png/svg, toolbar icons, panel.js/css (webview), walkthrough pages.
```

The engine (`engine.ts`, `formatter/`, `compressor/`, `presets.ts`, `types.ts`) does not import `vscode`. Everything VS Code-specific lives in `extension.ts`, `commands/`, `config/`, `ui/` and `utils/`.

## Data flow

```text
command / menu / panel / Format Document
        │
        ▼
targetFor(document, selection) ──► text + range + base indent
        │
buildOptions(preset, document, indentation)   ← settings, editor indentation, workspace trust
        │
transform(text, options)
   1. postcss.parse            → CssParseError on invalid input (nothing applied)
   2. walkComments             → keep/remove per comment mode and patterns
   3. cssnano (level ≠ none)   → inline options only; browserslist query/path/defaults
   4. print(tree, layout)      → own printer
   5. postcss.parse(output)    → refuse if the output does not parse
        │
adaptOutput  → selection indentation, trailing newline, document EOL (LF/CRLF)
        │
applyText    → document still open? same version? backup (optimizations) → one WorkspaceEdit
```

The preview panel runs the same `compute()`. It keeps the last result together with the document version, and **Apply** applies exactly that text. If the document changed in the meantime, it computes again first.

## Safety design

| Risk | Guard |
|---|---|
| Invalid input | The parse fails, so the edit is never built. The error shows a location and **Go to Error**. |
| Optimizer or printer bug producing invalid CSS | The output is parsed again before it is returned. |
| User typed while processing | `document.version` is compared before applying. On mismatch nothing is applied and a warning is shown. |
| Losing work | One `WorkspaceEdit` means one undo step. Optimizations also write a backup first. |
| Selections | Re-indented to the selection's line. Root-level declarations keep every `;`. |
| Workspace code execution | cssnano always gets inline options. browserslist config is read only in trusted workspaces. |
| Webview | CSP `default-src 'none'`, nonce script, no `innerHTML`. Every message is validated against fixed enums. |
| Huge files | Above `performance.largeFileThresholdKB` the engine runs in a worker thread with a progress notification; Cancel terminates the worker. Above `performance.maxFileSizeKB` the user confirms first. |

## Printer rules

- A *block* is a rule, or an at-rule with `{}`. A block that *contains blocks* follows `nestedBlocks`; any other block follows `leafRules`. Inside an inline block, everything is inline.
- Blank lines between siblings: none around declarations, and none after a comment (a comment belongs to what follows it). Around a *section* (an expanded block that contains blocks) `blankLinesAroundBlocks` applies; otherwise `blankLinesBetweenRules`. With `blankLineBeforeComments` (Structured), a comment after a rule or block gets at least one blank line. Only a comment on the same line as a declaration stays on that line.
- Selectors are split at top-level commas. Only the `>`, `+` and `~` combinators at depth 0 are re-spaced.
- Values: whitespace runs are collapsed outside strings and comments. Pretty mode keeps the lines of multi-line values.
- Hack prefixes (`*zoom`) come from PostCSS `raws.before`. Comments inside selectors and values come from `raws.*.raw`, and are printed only when comments are preserved and the value was not rewritten.

## Bundling

esbuild bundles `src/extension.ts` and its dependencies (PostCSS, cssnano 10, browserslist, caniuse-lite) into `dist/extension.js`, with `vscode` external. The VSIX ships that file, `media/`, the docs and the license files. Activation is on `onLanguage:css` and on the contributed commands.
