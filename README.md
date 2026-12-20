# CSS Power Compressor

Minify, optimize and format CSS inside VS Code. It offers five layouts, including **One Rule Per Line** and **Structured Media Query**, and ten presets. A preview panel shows the result side by side with the original and the bytes saved. Every layout and level preserves the CSS's meaning (AGGRESSIVE is the one level that can change rendering, and says so).

Since 2.0 it also formats and minifies the other files a web project has: SCSS, Less, JavaScript, JSX, TypeScript, TSX, JSON, YAML, Markdown, HTML and **EJS** (with its `<% %>` tags kept safe). See [Other languages](#other-languages).

Everything runs locally and offline. Nothing is uploaded, and there is no telemetry.

![The CSS Power Compressor action menu on a CSS file, listing Production CSS, the format-only layouts and the compression levels](media/screenshots/action-menu.png)

![The preview panel next to a CSS file, showing the preset, format, optimization and comment options and the result: 651 B to 585 B, 10.1% smaller](media/screenshots/preview-panel.png)

![A stylesheet after Structured Media Query: each rule on one line, @media blocks opened with their rules indented](media/screenshots/structured-media-query.png)

![Minify JavaScript shown as a diff preview, with Apply and Discard buttons in the notification](media/screenshots/minify-diff-preview.png)

## Why

Most CSS tools do one job: a minifier gives you one unreadable line, and a formatter gives you one declaration per line. Many hand-written stylesheets use a compact style in between, with each rule on one line and `@media` blocks kept readable:

```css
.infoPanel { width: 100%; color: red; }

@media (max-width: 899px) {
  .infoPanel { left: 12px; right: 12px; max-height: 34svh; }
  .infoPanel .panelTitle { margin: 0 30px 6px 0; font-size: 16.8px; }
}
```

CSS Power Compressor produces that layout, a normal pretty layout, a production minifier, and anything in between. Formatting and optimization are separate choices.

## Features

- **Five layouts:** Full Single-Line Minify, One Rule Per Line, Structured Media Query, Standard Pretty CSS, and Custom (indentation, spacing, line breaks, blank lines, semicolons, final newline).
- **Optimization levels:** None, Conservative, Standard, Advanced (maximum safe) and Aggressive, with 23 individual switches on top. Colors, numbers and units, quotes, `url()`, fonts, `calc()`, shorthands, duplicates, rule merging and more.
- **Ten presets**, plus your own saved presets (save, rename, duplicate, delete).
- **Preview panel:** original and result side by side, original size, new size, bytes saved and percentage. Buttons for Apply, Cancel, Copy Output, Reset and Save as Preset.
- **Comment control:** keep all comments, keep only license comments (`/*! … */`, `@license`, `@preserve`, plus your regex patterns), or remove all.
- **Safe editing:** invalid CSS is never changed, and you get the error location. Each change is one undo step. Unsaved changes and selections work. The output is checked to parse before it is applied. Before an optimization, the previous content is backed up.
- **Modern CSS:** `var()`, `calc()`, `clamp()`, `min()`, `max()`, `color-mix()`, `@layer`, `@container`, `@scope`, `@supports`, `@property`, `@font-face`, `@keyframes`, CSS nesting, custom properties, logical properties, new viewport units. Legacy hacks such as `*zoom` and `_height` are kept.
- **Browser-target aware:** uses your project's browserslist config in trusted workspaces, or a query you set.

## Supported files

| Language | Format | Minify |
|---|---|---|
| CSS | Own engine: five layouts, presets, panel | cssnano, five levels |
| SCSS, Less | Prettier | — (compile to CSS first; the CSS optimizer would break their syntax) |
| JavaScript | Prettier | terser |
| JSX, TypeScript, TSX | Prettier | — (compile first) |
| JSON | Prettier | whitespace removed outside strings |
| JSON with Comments | Prettier | — |
| YAML, Markdown | Prettier | — |
| HTML | js-beautify (the engine of VS Code's built-in HTML formatter) | html-minifier-terser |
| EJS (`*.ejs`) | js-beautify, tags protected | html-minifier-terser, tags protected |

## Other languages

HTML and EJS are formatted with js-beautify, the engine of VS Code's own HTML formatter, and **text is never re-wrapped**: a paragraph stays on its line, and tags are never split as `</b` + `>`.

- **Text in every element** (`<p>`, `<div>`, `<span>`, `<li>`, `<h1>`, `<a>`, `<button>`, `<td>`, …) that is written over several lines is joined into one line. This never changes the page, because browsers show such a line break as a space.
- Every element and comment keeps its own line, and blank lines between them are removed.
- In EJS, each `<% %>` control tag (`if`, `forEach`, …) stays on its own line, and output tags (`<%= %>`) join the text around them.
- `-%>`, `_%>` and `<%_` render exactly as before: the whitespace EJS removes at those tags is removed first, so the formatter's indentation and the minifier's spaces never show up in the output.
- **Kept exactly as written:**
  - `<pre>`, `<textarea>`, `<script>`, `<style>` and comments;
  - attribute values (a multi-line `title` stays multi-line);
  - **elements that CSS makes whitespace-sensitive**, with `white-space: pre`, `pre-wrap`, `pre-line` or `break-spaces`. These are found through an inline `style`, or a simple `.class` rule in the file's own `<style>`. Minify keeps them too.
- Plain **Format** keeps the line breaks of `<pre>`, `<textarea>` and elements whose CSS is `white-space: pre…` (inline style or a `.class` rule in the file's `<style>`), because there a line break shows on the page. To join those too, pick **Format HTML — also join `<pre>`, `<textarea>` and white-space: pre… lines** in the action menu, or turn on `code.joinPreformattedLines`. Only line breaks become spaces; other spaces stay. **This changes what the page shows.**
- Long lines stay long. Turn on VS Code's word wrap (`Alt+Z`, or `"editor.wordWrap": "on"`) to see them wrapped on screen.

The other languages are formatted with [Prettier](https://prettier.io). Minifying uses terser or html-minifier-terser. All of these run on the **whole file** (a selection is ignored). The CSS layouts, presets and the panel stay CSS-only.

- **Formatting options** for the Prettier languages, later ones winning (HTML and EJS use the editor's indentation only):
  1. The editor's indentation.
  2. The `code.*` settings: `printWidth`, `singleQuote`, `semi`, `trailingComma` (JSON with Comments gets trailing commas only when the file already has one, since tools read `tsconfig.json` and `.eslintrc.json` with `JSON.parse`).
  3. The nearest `.prettierrc`, `.prettierrc.json` or `package.json` `"prettier"` key in the workspace folder. Only JSON configs are read; YAML or JavaScript configs and `overrides` are ignored. Turn this off with `code.useProjectPrettierConfig`.
- **Minify** follows `comments.mode`, and saves a backup first. For HTML, EJS and JavaScript, the action menu also has **Minify — also remove comments**, which removes every comment (license comments too) for that run, whatever the setting says.
  - JavaScript keeps top-level names, so globals used by other scripts keep working.
  - HTML keeps one space wherever there was whitespace, so inline layout does not change.
  - JSON keeps numbers and strings exactly as written.
- **EJS:**
  - `<% %>` tags are never edited, moved or dropped. If one would be, the file is left unchanged and you get an error.
  - `<script>` and `<style>` elements that contain EJS, and HTML comments that contain EJS, are kept exactly as written.
  - A template that opens an element in two `<% if %>` branches and closes it once is formatted without adding a closing tag (this is checked).
  - A literal `<%%` is kept.
- **Preview:** turn on `previewBeforeApply`, or pick **Preview…** in the action menu. The result opens in a diff editor with **Apply** / **Discard**.
- **Format Document** works for these languages once you choose CSS Power Compressor as their formatter.
- **Performance:** Prettier is loaded the first time it is needed (about 0.2 s). Files above 100 KB run in a worker thread with Cancel.
- **Checked by rendering:** the test suite renders HTML pages and EJS templates (with the real `ejs` package and several data sets) in a browser before and after format and minify. It compares the visible text, the element tree, form values and screenshots.

## Format a selection, and CSS or JavaScript inside HTML

- **Format Selection:** select lines, then right-click → **Format Selection** / **Format Selection With…** (or `Ctrl+K Ctrl+F`, or this extension's **Format** with text selected). Only the selected lines change. Like VS Code's own formatters, the selection grows to whole blocks when it needs to:
  - JavaScript and TypeScript use Prettier's range formatting, which extends the range to whole statements. JavaScript inside `<script>` is widened to whole statements the same way.
  - JSON and JSON with Comments: any selection works, even a few members of an object. Only the whitespace inside it changes.
  - SCSS, Less and CSS: a selection that opens or closes a block grows to the whole block.
  - HTML and EJS: a selection that starts or ends inside a tag, a comment, `<pre>` or `<textarea>` grows to cover it. Lines inside `<pre>` are never re-indented.
  - Format Selection is not offered for YAML and Markdown, where a few lines on their own can change what the file means.
- **Minify and the optimization presets need complete code.** Otherwise nothing changes and the error says why:
  - CSS: whole rules or declarations, never starting after a selector or ending inside a value.
  - JavaScript: whole statements.
  - HTML/EJS: the selection must not cut through a tag, a comment or `<pre>`.
  - JSON: a whole value, or whole members or items (`"a": 1, "b": 2`), never starting or ending inside a string.
- **Minify Selection:** select code, then right-click → **Minify Selection** (next to Format Selection), or press `Shift+Alt+M`. Only the selection is minified. It works in CSS, JavaScript, JSON, HTML and EJS, and the menu item and shortcut appear only there.
- **The action menu with a selection** (`Shift+Alt+X`) labels every item "… selection". Every item then works on the selected lines only: Format, Minify, Minify — also remove comments, and the previews.
- **CSS inside `<style>`:** in an HTML or EJS file, select the CSS. Every CSS command then works on that CSS only, with the selection's indentation:
  - the action menu (`Shift+Alt+X`) with all presets and layouts, such as Structured Media Query or Production CSS;
  - Minify (`Shift+Alt+M`) and the preview panel (`Shift+Alt+P`);
  - right-click → **CSS Power Compressor** → layouts;
  - Format Selection.
- **Any part of it works:** a single rule or a few lines inside `<style>`, or one statement inside `<script>`.
- **A whole `<style>` or `<script>` element selected with its tags** also works. The selection narrows to the code between the tags.
- **The menus follow the selection.** Right-click → CSS Power Compressor shows the CSS layouts only when the selection is CSS. With JavaScript selected, `Shift+Alt+X` opens the JavaScript menu.
- **JavaScript inside `<script>`:** select the code. Then Format (Prettier) and Minify (terser) work on it as JavaScript. Scripts of other types (JSON, templates) are not treated as JavaScript.
- Minify with nothing selected minifies the whole HTML file, including every `<style>` and `style=""` (this extension's own CSS engine at the Production level, which knows nesting and `@layer`) and `<script>` (terser, function and class names kept). End tags whose start tag is in another file (a footer partial's `</div>`) are kept.

## How it works

1. **Parse.** PostCSS builds an abstract syntax tree. If parsing fails, the command stops, shows the line and column, and does not change your file.
2. **Optimize (optional).** cssnano 10 runs with exactly the switches the chosen level and overrides allow. Comments are filtered before this step according to your comment setting.
3. **Print.** The extension's own printer lays the tree out in the chosen mode. It changes only whitespace and optional semicolons. Strings, escapes and comments are copied byte for byte.
4. **Verify.** The output is parsed again. If it does not parse, nothing is applied. When only formatting, the result must also have exactly the same tokens as the input: only whitespace and optional semicolons may differ.

### What is checked before anything is applied

Every format and minify is checked against your original. If the check fails, your file is left unchanged and the message starts with "Safety check failed".

| Language | Check | What it proves |
|---|---|---|
| CSS (format) | Same tokens, ignoring layout whitespace | Selectors, values, comments, strings, escapes and order are unchanged |
| SCSS, Less | Same tokens; numbers, colors and quotes keep their original spelling | `0.50px`, `#FF0000` and `'x'` stay as written |
| JavaScript, TypeScript, JSX, TSX | Same syntax tree and same comments; minified output must parse | The code means the same |
| JSON, JSON with Comments | Same tokens; numbers keep their spelling | Values, comments and big numbers are unchanged |
| YAML | Same data in every document, same comments and tags (`!Ref`) | The data is unchanged |
| Markdown | Same document tree | Code blocks, links, lists and text render the same |
| HTML, EJS | Same elements in the same order, same attributes and text; EJS tags identical | The page structure is unchanged |

Formatting is also idempotent: formatting a formatted file changes nothing.

### Formatting vs. minification

- **Formatting** (level *None*) changes only layout. Selectors, values and rules stay exactly as written.
- **Minification** uses the single-line layout and an optimization level, which rewrites values and rules into shorter equivalents.

The two choices combine freely. For example, you can run Advanced optimization with the Pretty layout.

## Opening it

| Where | What |
|---|---|
| Editor title bar | The CSS Power Compressor icon, top right, appears on supported files and opens the action menu. |
| Keyboard | `Shift+Alt+X` (`Shift+Option+X` on macOS) opens the action menu. |
| Right-click in an editor | **CSS Power Compressor** submenu (the CSS layouts are listed only in CSS files). |
| Command Palette | Commands start with **CSS Power Compressor:**. |
| Format Document / Format Selection | Works after you choose CSS Power Compressor as the CSS formatter. Formatting only, never optimization. |

In the action menu, the eye button next to a preset previews it before anything is applied.

### Commands

`Show Actions…`, `Open Panel`, `Minify`, `Format`, `One Rule Per Line`, `Structured Media Query`, `Custom Formatting`, `Compress with Current Preset`, `Apply Preset…`, `Preview Changes`, `Manage Custom Presets…`, `Open Backup…`, `Restore Defaults`, `Open Documentation`.

`Minify`, `Format`, `Show Actions…` and `Preview Changes` work in every supported language; the others are CSS-only. In CSS, if text is selected, commands work on the selection only and keep its indentation; otherwise, and in other languages always, they work on the whole file.

### Keyboard shortcuts

Three keys each, built on the shortcut you already know: VS Code formats with `Shift+Alt+F`.

| Action | Windows / Linux | macOS |
|---|---|---|
| **Format** (VS Code's Format Document, once this extension is the formatter) | `Shift+Alt+F` | `Shift+Option+F` |
| **Minify** | `Shift+Alt+M` | `Shift+Option+M` |
| **Preview** | `Shift+Alt+P` | `Shift+Option+P` |
| **Action menu** (all layouts and presets) | `Shift+Alt+X` | `Shift+Option+X` |

- They work in every supported language, while the editor has focus.
- The 1.x shortcuts `Ctrl+Alt+Shift+C`, `Ctrl+Alt+Shift+M` and `Ctrl+Alt+Shift+P` (`Cmd+Alt+Shift+…` on macOS) still work on Windows and macOS. On Linux, `Ctrl+Alt+Shift+C` is VS Code's own Copy Path, so these three use the `Shift+Alt+X/M/P` keys instead.
- `Ctrl+Alt+Shift+S` (Structured Media Query) was removed in 2.0, because current VS Code uses it for a Chat command. Structured is in the action menu.
- The test suite checks every shortcut against VS Code's default keybindings on Windows. You can change them in **Keyboard Shortcuts**.

## Presets

| Preset | Layout | Optimization | Comments |
|---|---|---|---|
| Production CSS (default, listed first) | Single line | Advanced | license comments only |
| Minimal Compression | Single line | Conservative | setting |
| Standard Compression | Single line | Standard | setting |
| Maximum Safe Compression | Single line | Advanced | setting |
| Aggressive Compression | Single line | Aggressive ⚠ | setting |
| Standard Readable CSS | Pretty | None | setting |
| One Rule Per Line | One rule per line | None | setting |
| Structured Media Query | Structured | None | setting |
| Preserve Everything | Pretty | None | all kept |
| Custom Preset | your `custom.*` layout | `optimization.level` | setting |

Each preset in the menu shows a short sample of its output, e.g. `.a {↵  color: red;↵}` for Readable or `#ff0000 → red, 0.50 → .5` for Standard Compression. **Preserve Everything** has the same layout as Readable; it differs only in always keeping every comment, even when `comments.mode` removes them. That is why it is not in the action menu; choose it in the panel or with the `defaultPreset` setting.

"setting" means the `cssPowerCompressor.comments.mode` setting, which defaults to keeping all comments.

**Aggressive** renames `@keyframes` and counter names, rebases `z-index` values, removes at-rules that look unused in the current file, and rewrites custom property values. These changes can break CSS that other files or scripts depend on. It is never the default. Review its output before applying.

## Advanced options

Open the panel (**CSS Power Compressor: Open Panel**) and expand **Advanced optimizations** to switch individual optimizations on or off for the current run. To make an override permanent, use `cssPowerCompressor.optimization.overrides`. See `docs/COMPRESSION-GUIDE.md`.

## Settings

Main settings:

- `defaultPreset`
- `formatMode`
- `optimization.level` and `optimization.overrides`
- `comments.mode` and `comments.preservePatterns`
- `browserslist`
- `previewBeforeApply`
- `backup.enabled`
- `performance.largeFileThresholdKB` and `performance.maxFileSizeKB`
- `customPresets`
- `showReleaseNotes`
- the `custom.*` layout options
- `code.printWidth`, `code.singleQuote`, `code.semi`, `code.trailingComma`, `code.useProjectPrettierConfig` (other languages)

Full list: `docs/SETTINGS.md`. The extension writes only to user settings, never to workspace settings.

## Install from a VSIX

```powershell
code --install-extension .\dist\css-power-compressor-2.1.0.vsix
```

Or, in VS Code: **Extensions** view → **…** (More Actions) → **Install from VSIX…** → pick the file.

## Updating

- **Marketplace installs** are updated by VS Code automatically.
- **VSIX installs are not updated automatically.** To update, install the newer `.vsix` the same way. It replaces the old version, and your settings and presets are kept.

After an update, one notification links to the release notes. You can turn it off with `showReleaseNotes`. Details are in `docs/INSTALLATION.md`.

## Known limitations

- Minify is not available for SCSS, Less, JSX, TypeScript, TSX, JSON with Comments, YAML and Markdown.
- YAML and Markdown have no Format Selection; use Format Document.
- Only JSON Prettier configs are read; `overrides` and Prettier plugins are not supported.
- JavaScript, TypeScript, Markdown and YAML are formatted by Prettier, which may change quote style (`'x'` → `"x"`), number spelling (`1.50` → `1.5`) or list markers (`*` → `-`). The meaning is verified to be the same. CSS, SCSS, Less and JSON keep their original spelling.
- Code inside Markdown fences, JavaScript template literals (styled-components, `css` tags) and non-JavaScript `<script>` bodies (templates), and any JavaScript `<script>` that does not parse, is kept exactly as written while the rest of the file is formatted.
- Minifying JavaScript removes `debugger;` statements.
- SCSS and Less: the whitespace between tokens is not compared when a format is verified (Prettier never changes it); values, strings, comments and names are compared exactly.
- JavaScript and TypeScript: a comment's exact position relative to the code is not verified, only each comment's kind (line or block), order and text.
- Formatting CSS collapses whitespace inside custom property values (`--x:   2px    3px` → `--x: 2px 3px`). Scripts reading it with `getPropertyValue()` see the shorter text.
- If Prettier or the built-in formatters are also installed, VS Code asks which formatter to use. Pick one per language with `"editor.defaultFormatter": "csspowertools.css-power-compressor"` in that language's settings block.
- Format-on-save errors appear in the status bar and in **Output › CSS Power Compressor**, not as pop-ups.
- HTML formatting puts block elements (`<li>`, `<div>`, …) on their own lines. If your CSS turns such elements inline and they were written with no space between them, a visible space can appear. Every HTML formatter, including VS Code's and Prettier's, does this, because none of them reads your CSS. Minify never adds space.
- `white-space: pre…` is detected only from inline styles and simple `.class` rules in the same file. A rule in an external stylesheet, or one with a more complex selector, is not seen.
- A literal `<` in HTML text (`a < b`) must be written `&lt;`. Otherwise minify stops with an error at that line, and the file is not changed.
- Inputs above `performance.largeFileThresholdKB` run in a worker thread, so Cancel stops them at once. Smaller inputs run inline and are not cancellable (they finish in well under a second).
- Comments inside a value or selector (`1px /* a */ 2px`) are dropped when an optimization rewrites that value, or when comments are not set to *preserve all*.
- In Pretty mode, multi-line values keep their lines. In other modes they are joined onto one line.
- Browser-target-aware optimizations use the `defaults` targets in untrusted workspaces, unless you set `cssPowerCompressor.browserslist`.
- Aggressive optimization can change rendering by design.

## Documentation

Features (`docs/FEATURES.md`) · Compression guide (`docs/COMPRESSION-GUIDE.md`) · Formatting guide (`docs/FORMATTING-GUIDE.md`) · Settings (`docs/SETTINGS.md`) · Installation & updates (`docs/INSTALLATION.md`) · FAQ (`docs/FAQ.md`) · Architecture (`docs/ARCHITECTURE.md`) · Testing (`docs/TESTING.md`) · Research (`docs/RESEARCH.md`) · Changelog (`CHANGELOG.md`)

Inside VS Code: **CSS Power Compressor: Open Documentation**.

## License

MIT. See the `LICENSE` file.
