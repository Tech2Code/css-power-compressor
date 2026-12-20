# Features

## Layouts (formatting)

| Mode | Result |
|---|---|
| Full Single-Line Minify | `.box{width:100%;color:red}.title{font-size:20px}` |
| One Rule Per Line | `.box { width: 100%; color: red; }`, one rule per line; at-rule groups on one line |
| Structured Media Query | Rules on one line; `@media`, `@supports`, `@layer` and nested blocks expanded and indented |
| Standard Pretty CSS | One declaration per line, no blank lines between rules, a blank line around `@media` blocks |
| Custom | 15 settings: indentation, spacing, line breaks, blank lines, comments, semicolons, final newline |

Details: [FORMATTING-GUIDE.md](FORMATTING-GUIDE.md).

## Compression (optimization)

- Five levels: None, Conservative, Standard, Advanced (maximum safe), Aggressive.
- 23 switches in five groups: General, Colors, Values, Rules, Risky. Change them per run in the panel, or always via settings.
- Browser-target aware, using the project browserslist config (trusted workspaces), a query you set, or `defaults`.
- Custom properties are preserved unless you opt in.

Details: [COMPRESSION-GUIDE.md](COMPRESSION-GUIDE.md).

## Comments

Three modes: preserve all, keep only important or license comments plus your regex patterns, or remove all. They apply to compression and minify; the built-in format-only presets (Readable, One Rule Per Line, Structured, Custom Formatting) always keep every comment. Comments between selectors, inside rules, inside at-rules and on the same line as a declaration are kept in place.

## Presets

Ten built-in presets, Production CSS first: Production CSS, Minimal, Standard, Maximum Safe, Aggressive, Standard Readable CSS, One Rule Per Line, Structured Media Query, Preserve Everything, and Custom. In the action menu each one shows a sample of its output. Preserve Everything is left out of the menu (since 2.1.0 every format-only preset keeps all comments, so it is the same as Readable); it is still in the panel and the `defaultPreset` setting. You can also save your own presets from the panel, then rename, duplicate, delete (with Undo) or apply them with **Manage Custom Presets…**.

## Other languages

- **Format:**
  - Prettier for SCSS, Less, JavaScript, JSX, TypeScript, TSX, JSON, JSON with Comments, YAML and Markdown.
  - js-beautify (VS Code's own HTML formatter engine) for HTML and EJS. It never re-wraps text.
- **Minify:** JavaScript (terser), JSON (whitespace outside strings), HTML and EJS (html-minifier-terser).
- EJS `<% %>` tags are protected and checked: they are never changed, moved or dropped.
- Options come from the editor indentation, the `code.*` settings and the project's JSON Prettier config.
- Format Document provider, diff preview with Apply / Discard, backup before minify, and a worker thread above 100 KB.

## User interface

- **Editor title button** on supported files. On CSS it opens a menu of every layout and preset, each with a preview (eye) button. On other languages it offers Format, Minify and their previews.
- **Preview panel:**
  - Original and result side by side.
  - Original size, new size, bytes saved and percentage.
  - Preset, layout, level and comment pickers, plus the advanced switches.
  - Apply (also `Ctrl+Enter`), Cancel, Copy Output, Reset and Save as Preset.
  - Uses your theme colors and is keyboard accessible.
  - Large files show the first 200,000 characters; Apply and Copy use the full result.
- **Right-click submenu**, **Command Palette** commands, and four keyboard shortcuts.
- **Format Document / Format Selection** provider.
- **Get Started walkthrough** on first install. After an update, a single dismissible release-notes notification.

## Safety

- The CSS is parsed first. Invalid CSS is never changed, and the error message has a **Go to Error** button.
- Each change is one edit, so it is one undo step; redo works too.
- Works on unsaved changes and on untitled documents.
- If the document changes while processing, nothing is applied.
- The output is parsed again before it is applied.
- Every format and minify is checked against the original before it is applied, in every language: CSS formatting may change only whitespace; SCSS, Less and JSON keep their original value spelling; JavaScript and TypeScript must have the same syntax tree and comments; YAML the same data, tags and comments; Markdown the same document tree; HTML and EJS the same elements, attributes and text in the same order. If a check fails, the file is left unchanged and the message starts with "Safety check failed".
- Formatting is idempotent: formatting a formatted file changes nothing.
- Format-on-save errors go to the status bar and **Output › CSS Power Compressor** instead of a pop-up.
- Before an optimization, the previous content is backed up (newest 20 kept; **Open Backup…**).
- Selections keep their indentation, and LF/CRLF line endings are kept.
- Large inputs run in a worker thread with progress and a Cancel that stops the work at once. Very large inputs ask before running.

## Modern and legacy CSS

Covered by tests: `var()`, `calc()`, `clamp()`, `min()`, `max()`, `color-mix()`, `@media` (including range syntax), `@supports`, `@container`, `@layer`, `@scope`, `@keyframes`, `@font-face`, `@property`, `@page`, `@import … layer()`, CSS nesting, custom properties (including empty and `{}` values), logical properties, `dvh`/`svh`/`lh` units, `!important`, data URLs, Unicode, escaped selectors, IE hacks (`*zoom`, `_height`, `progid:` filters).
