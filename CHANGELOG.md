# Changelog

All notable changes to this extension are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [2.1.0] - 2026-12-20

Zero code damage: every format and minify is now checked against your original before it is applied, and three formatters that silently changed values were fixed.

### Added

- **Format-on-save errors no longer pop up.** A file that cannot be formatted shows a status-bar note, and the details go to **Output › CSS Power Compressor**. Commands still show the error with **Go to Error**.
- **Continuous integration** builds, lints, tests and packages the extension on Linux and Windows.
- **CSS formatting is now verified.** After a format-only run (no optimization) the extension checks that the printer changed only whitespace and optional semicolons. If anything else differs, the file is left unchanged.
- **JavaScript and TypeScript are verified.** Format (JS, JSX, TS, TSX) checks that the code still has the same syntax tree and the same comments, ignoring layout and spelling that does not change meaning (quote style, `0XFF`, `1.50`, unquoted keys, JSX indentation). Minified JavaScript must still parse. A result that fails is discarded and the file is left unchanged.
- **JSON, JSON with Comments and YAML are verified.** Format and Format Selection check that the JSON tokens are the same (numbers as written), and that the YAML data, tags and comments are the same. JSON minify checks the tokens too. If anything else differs, the file is left unchanged.
- **Markdown format results are verified too.** The formatted document must have the same structure and text (list markers and `*em*` → `_em_` may change). Otherwise the file is left unchanged.
- **HTML and EJS format and minify results are verified for element order, attributes and text.** Format checks that every element stays in place with the same attributes, comments, EJS tags and text (only whitespace may change), that `<pre>` and `<textarea>` keep their text (unless you asked to join their lines), and that re-indented `<script>` and `<style>` code is the same code. The body of a non-JavaScript `<script>` (`application/ld+json`, `text/template`) is treated as text, not as tags. Minify checks that no tag was added, dropped or moved. If anything else differs, the file is left unchanged.
- **Code inside other code is kept as written.** Code in Markdown fences, JavaScript template literals (styled-components, `css` tags) and non-JavaScript `<script>` bodies (templates), and any JavaScript `<script>` that does not parse, is not re-formatted; the rest of the file is. `text/ecmascript` and `application/ecmascript` scripts count as JavaScript.

### Changed

- **Restricted Mode:** in untrusted workspaces, workspace values of `cssPowerCompressor.comments.preservePatterns` and `cssPowerCompressor.browserslist` are ignored. A pattern there could hang the extension.
- **Format presets never remove comments.** Format, Standard Readable CSS, One Rule Per Line, Structured Media Query and Custom Formatting (the built-in format presets) used to drop comments when `comments.mode` was `preserveImportant` or `removeAll`. They now always keep every comment. To remove comments, use a compress preset or the preview panel's Comments control. Your own presets with level "none" still follow `comments.mode`. "Preserve Everything" is now the same as "Readable" (its id is unchanged).

### Fixed

- **On Linux, `Ctrl+Alt+Shift+C` hid VS Code's own Copy Path.** On Linux the three `Ctrl+Alt+Shift+C/M/P` shortcuts now use `Shift+Alt+X/M/P`, which they duplicate anyway.
- **Formatting minified HTML or EJS with Windows line endings twice gave a different result.** Markup is now formatted in LF, so it is idempotent with CRLF files too.
- **Formatting JSON and JSON with Comments respelled numbers** (`1.50` to `1.5`, `1E3` to `1e3`, `1e+5` to `1e5`). Format and Format Selection now keep numbers as written.
- **Formatting SCSS and Less changed how values were written.** Prettier rewrote `0.50px` to `0.5px`, `0PX` to `0px`, `#FF0000` to `#ff0000`, `10.0em` to `10em`, `1E3` to `1e3`, `+.5` to `+0.5` and `'x'` to `"x"`, and added or removed a trailing comma before `)` in Sass maps. Format (and Format Selection) now changes only layout and keeps every value as you wrote it. If Prettier changes anything else, the file is left unchanged.
- **Format was not always idempotent.** On some JavaScript (for example minified code with comments) Prettier moved a comment on the first pass and re-wrapped the next line on the second, so formatting twice gave a different result than formatting once. Format now repeats until the output is stable (at most three passes) and refuses the file, leaving it unchanged, if it never settles.

## [2.0.2] - 2026-12-19

A deep audit on large files (300–650 KB of HTML, EJS, JavaScript, TypeScript, JSON, YAML, Markdown, SCSS, Less and CSS). The rendered pages were compared in a browser, JavaScript was run before and after, and ASTs were compared. Every whole-file action and thousands of random selections were checked.

### Bug fixes

- **HTML minify deleted end tags whose start tag is in another file.** A partial such as `footer.html` lost its `</div>`, which broke the page that includes it. EJS refused such partials altogether. These end tags are now kept, and HTML minify checks that no tag was added or dropped, as EJS already did.
- **HTML minify broke modern CSS in `<style>`:** nested rules (`.card { & .inner { … } }`) and `@layer` blocks stopped applying, because html-minifier's CSS minifier (clean-css) does not know them. CSS in `<style>` and `style=""` now goes through this extension's own engine at the Production level. CSS it cannot parse is kept as written.
- **A `<` written in text broke HTML and EJS.** Format turned `a<-b</p>` into `a<-b< /p>` and `c > d` into `c> d`, and Minify refused the file. Browsers read such a `<` as text, and so does the extension now.
- **JavaScript minify removed function and class names** (`(function named() {}).name` became `""`), which changes code that reads `fn.name` or `constructor.name`. Names are now kept, in JavaScript files and in HTML `<script>`.
- **Format added trailing commas to JSON with Comments.** VS Code gives that language to `tsconfig.json`, `.eslintrc.json` and `settings.json`, which many tools read with `JSON.parse` after stripping comments. Trailing commas are now added only when the file already has one.
- **Minify Selection changed the text of a multi-line `<pre>` or `<textarea>`** inside the selection: the result was re-indented, and those lines gained spaces. The same applied to a multi-line template literal in JavaScript. Such lines are no longer re-indented.
- **Format Selection in TypeScript reported a valid file as broken** when the selection was a parameter of an interface call signature, which Prettier's range formatting cannot handle. It now falls back to the statement around the selection. A real syntax error is still reported.
- An HTML minify error at the end of a file pointed to an earlier `</` instead of the real place.

### Changed

- **Format Selection widens the selection the way VS Code's own formatters do,** instead of refusing it:
  - **JSON and JSON with Comments:** any selection works, even a few members of an object. Only the whitespace inside the selection changes.
  - **SCSS, Less and CSS** (Format, Format Selection and the layout presets): a selection that opens or closes a block grows to the whole block. In CSS, one that cuts a selector list or a value written over several lines (`grid-template-areas`) grows to the whole statement, and whitespace alone changes nothing.
  - **HTML and EJS:** a selection that starts or ends inside a tag, a comment, `<pre>` or `<textarea>` grows to cover it.
  - **JavaScript inside `<script>`:** part of a statement grows to the whole statement, as in a `.js` file.
  - Minify and the optimization presets still need an exact, complete selection, and refuse anything else.
- **EJS templates that open an element in two `<% if %>` branches can now be minified.** The minifier no longer adds the end tag it thought was missing; the template is minified as written.
- **Minify Selection in JSON** also accepts members of an object or items of an array (`"a": 1, "b": 2`). A selection that starts or ends inside a string is refused.
- **"Format — also join `<pre>` and `<textarea>` lines" left other elements on several lines:** a `<div>` or `<span>` whose CSS is `white-space: pre…` stayed broken, and the menu did not say why. The item (and `code.joinPreformattedLines`) now joins those elements too, keeping their spaces, and both Format items say which elements keep their line breaks.
- **Minify, Minify Selection and `Shift+Alt+M` appear only where minify is available** (CSS, JavaScript, JSON, HTML, EJS). Before, they also appeared in SCSS, Less, TypeScript, JSX, YAML and Markdown files, where they only showed "not available".
- A parse error in Format Selection now points to its line in the document, also after the selection was widened.

## [2.0.1] - 2026-12-18

### Added

- **Format Selection for every language:** right-click → Format Selection / Format Selection With…, `Ctrl+K Ctrl+F`, or **Format** with text selected. Only the selected lines change. JavaScript and TypeScript use Prettier's range formatting; the other languages format the selected lines on their own and keep their indentation. HTML and EJS refuse a selection that cuts through a tag, a comment or `<pre>`.
- **Minify Selection:** right-click → Minify Selection (shown with a selection), or Minify / `Shift+Alt+M` with text selected, minifies only the selection, in CSS, JavaScript, JSON, HTML and EJS. HTML/EJS refuse a selection that cuts through a tag; JavaScript and JSON need complete code. With a selection, the action menu's items say "selection" and work on it.
- **CSS and JavaScript inside HTML/EJS:**
  - Any part of the code works, or the whole `<style>`/`<script>` element with its tags; the selection then narrows to the code.
  - The context menu shows the CSS layouts only when the selection is CSS. This uses the context key `cssPowerCompressor.selectionIn`.
  - Select CSS inside a `<style>` to run every CSS command on it (presets, Structured Media Query, One Rule Per Line, Minify, preview panel, Format Selection). Select JavaScript inside a `<script>` to format or minify it as JavaScript. The CSS commands appear in the context menu and the Command Palette of HTML/EJS files when text is selected.
- Action menu item **Minify — also remove comments** for HTML, EJS and JavaScript. It removes every comment for that run, whatever `comments.mode` says. The default `preserveAll` keeps HTML comments.
- Setting `code.joinPreformattedLines` (default off): also join the lines inside `<pre>` and `<textarea>` when formatting HTML or EJS. This changes what the page shows. EJS tags inside are kept as written.

### Changed

- **HTML and EJS are formatted with js-beautify,** the engine of VS Code's own HTML formatter, instead of Prettier.
  - Text is never re-wrapped, and tags are never split as `</b` + newline + `>`.
  - `<pre>` and `<textarea>` keep their text, and `<script>` and `<style>` end without a blank line.
  - EJS tags are still checked to come back unchanged and in order, and no closing tag may be added.
  - Other languages still use Prettier.
- **Text written over several lines is joined into one line** in every element, in HTML and EJS. Each element and comment keeps its own line, blank lines are removed, and EJS control tags stay on their own lines. The page does not change.
- **Elements that CSS makes whitespace-sensitive** (`white-space: pre`, `pre-wrap`, `pre-line`, `break-spaces`, from an inline style or a `.class` rule in the file's `<style>`) are kept exactly as written by format and minify.
- The HTML/EJS action menu has two Format items: one keeps `<pre>` and `<textarea>` as written, and one also joins their lines.
- An EJS template that opens an element in two `<% if %>` branches is now formatted (without adding a closing tag) instead of being refused.
- HTML minify writes boolean attributes short (`selected`, not `selected="selected"`).

### Bug fixes

- **A CSS rule could be deleted** when a selection started after its selector. For example, Production on a selection starting at ` {` of `.poem { … }` turned `.poem {…} .code-like {…}` into `.poem.code-like{…}`. A rule without a selector is now refused instead of silently dropped. A CSS selection must also start and end between rules or declarations; one that ends inside a value (such as `grid-template-areas:` with its strings on the next lines) is refused too.
- **Part of a JavaScript expression could be minified away:** `1 + 2` picked out of `a * 1 + 2` minified to nothing. A JavaScript selection that is minified or formatted on its own (Minify Selection, or code inside `<script>`) must now be whole statements.
- **HTML Minify Selection added tags to partial markup** (`<p>a` became `<p>a</p>`, a stray `</p>` became `<p></p>`). A selection whose tags would change is refused, and so is minifying an EJS template that opens an element in two branches.
- **Custom property values were rewritten below Aggressive**, against what the docs promise. For example, Advanced turned Bulma's `--x: calc(0.75em - 1px)` into `calc(.75em - 1px)`. Only two cssnano plugins have an option to skip them, so the values are now set aside before optimizing and put back after. Aggressive still optimizes them.
- **A comment inside a value survived "remove all" and vanished on a second run.** For example, Bootstrap's `content: var(--d, "/") /* rtl: … */`. Comments inside values, selectors and at-rule preludes are now dropped whenever comments are not kept, so one run gives the final result.
- **Format Selection broke YAML and Markdown** (block scalars, lists and code fences cut in two). Format Selection is no longer offered for them; use Format Document.
- **HTML formatting broke text onto several lines** at the print width (2.0.0 used Prettier for HTML).
- **EJS minify failed on a literal `<%%`** with a parse error that printed the rest of the document.
- **EJS `-%>`, `_%>` and `<%_` could render with an extra space** after format or minify, because indentation or a collapsed line break was left where EJS removes whitespace. That whitespace is now removed first, as EJS does, so the rendered output is identical.
- An HTML minify parse error now names the line and column (with **Go to Error**). If the cause is a bare `<` in text, it says to write `&lt;`.

### Breaking changes

- HTML and EJS formatting output differs from 2.0.0: VS Code's formatter style instead of Prettier's. `code.printWidth` and the project `.prettierrc` no longer apply to HTML and EJS.

## [2.0.0] - 2026-12-18

### Added

- **Formatting for other languages** with Prettier 3: SCSS, Less, JavaScript, JSX, TypeScript, TSX, JSON, JSON with Comments, YAML, Markdown, HTML and EJS. Options come from the editor indentation, the new `code.*` settings, and the project's JSON Prettier config (`.prettierrc`, `.prettierrc.json`, `package.json` `"prettier"`).
- **Minify for JavaScript** (terser, top-level names kept), **JSON** (whitespace outside strings only), **HTML and EJS** (html-minifier-terser). `comments.mode` applies, and a backup is saved first.
- **EJS support:** `*.ejs` files get the `ejs` language.
  - `<% %>` tags are protected and checked, so they are never changed, moved or dropped.
  - `<script>`, `<style>` and HTML comments that contain EJS are kept as written.
  - Templates whose elements open in two `<% if %>` branches are refused instead of getting extra closing tags.
- Diff preview with Apply / Discard for other languages (`previewBeforeApply`, or **Preview…** in the action menu).
- The action menu follows the file: CSS shows its layouts and presets (the menu now says so, and that other files get Format and Minify), while JavaScript, TypeScript, HTML, EJS, JSON and the rest get Format, Minify and their previews.
- Format Document provider for all the new languages.
- Settings `code.printWidth`, `code.singleQuote`, `code.semi`, `code.trailingComma`, `code.useProjectPrettierConfig`.
- **Short keyboard shortcuts**, three keys each, next to VS Code's own `Shift+Alt+F` (Format Document):
  - `Shift+Alt+M`: Minify.
  - `Shift+Alt+P`: Preview.
  - `Shift+Alt+X`: action menu.

  On macOS they are `Shift+Option+…`. The 1.x shortcuts `Ctrl+Alt+Shift+C/M/P` still work.

### Changed

- **Minify** and **Format** (previously "Minify CSS" / "Format CSS"), **Show Actions…**, **Preview Changes**, the editor title button, the context submenu and their shortcuts now work in every supported language. The CSS layouts, presets and the panel stay CSS-only.
- Prettier and the minifiers are a separate bundle (`dist/languages/index.js`, about 3 MB), loaded on first use. Files above 100 KB in other languages run in the worker thread with Cancel.
- The keybinding test now compares modifiers in any order and ignores this extension's own entries. Previously it compared the raw text, so it could never detect a collision for a shortcut with several modifiers.

### Bug fixes

- `Ctrl+Alt+Shift+S` (Structured Media Query) hid VS Code's own Chat command **Attach App Window Screenshot**, which uses the same keys in current VS Code builds. The shortcut is removed (see Breaking changes).

### Breaking changes

- **`Ctrl+Alt+Shift+S` no longer runs Structured Media Query.** Use the action menu (`Shift+Alt+X`), or assign your own key to `cssPowerCompressor.structured` in **Keyboard Shortcuts**.
- The extension now activates for, and contributes a formatter to, the new languages. If you have no `editor.defaultFormatter` for one of them, VS Code may ask which formatter to use.

## [1.1.2] - 2026-12-17

### Changed

- Commands are listed as **CSS Power Compressor: …** in the Command Palette (previously "CSS Compressor: …"), so they cannot be confused with other extensions named "CSS Compressor". Keyboard shortcuts and command IDs are unchanged.

### Bug fixes

None.

### Breaking changes

None.

## [1.1.1] - 2026-12-17

### Changed

- **Preserve Everything is no longer in the action menu.** With default settings its output matches Standard Readable CSS. It is still available in the panel's preset list and the `defaultPreset` setting.

### Bug fixes

None.

### Breaking changes

None.

## [1.1.0] - 2026-12-17

### What's new

- **Production CSS is listed first** in the action menu, the panel and the `defaultPreset` setting. The menu shows the Compress presets before the Format presets.
- **Every preset shows a sample of its output** in the menu and the panel (e.g. `.a {↵  color: red;↵}` or `#ff0000 → red`), so the presets are easy to tell apart.
- **Structured Media Query:** a blank line before a comment that follows a rule or block, so comments read as section headers. New setting `custom.blankLineBeforeComments` for the Custom layout.
- Custom Formatting has a gear button in the menu that opens its settings.

### Changed

- **Standard Pretty CSS:** no blank line between rules any more. `@media` and other blocks that contain rules still get one blank line around them.
- A comment written on the same line *after a rule* now moves to its own line. A comment on the same line as a declaration still stays there.

### Bug fixes

None.

### Breaking changes

None. Only whitespace in formatted output changes.

## [1.0.0] - 2026-12-17

First release.

### What's new

- Five layouts: Full Single-Line Minify, One Rule Per Line, Structured Media Query, Standard Pretty CSS and Custom.
- Optimization levels (None, Conservative, Standard, Advanced, Aggressive) powered by cssnano 10, with 23 individual switches.
- Ten built-in presets, plus custom presets you can save, rename, duplicate and delete.
- Preview panel with original and result side by side, sizes, bytes saved and percentage. Buttons for Apply, Cancel, Copy Output, Reset and Save as Preset.
- Editor title bar button, action menu, context submenu, Command Palette commands and keyboard shortcuts.
- Format Document / Format Selection provider (layout only).
- Comment modes: preserve all, keep license comments only (plus your regex patterns), or remove all.
- Safe editing:
  - Invalid CSS is never changed, and the error location is shown.
  - Each change is one undo step.
  - If the document changes while the extension is working, nothing is applied.
  - The output is parsed again before it is applied.
  - The previous content is backed up before an optimization.
- Large files (over 500 KB by default) are processed in a background worker thread with a progress notification; Cancel stops the work immediately.
- Selection-only formatting that keeps indentation. The document's line endings (LF or CRLF) are kept.
- Get Started walkthrough on first install. One release-notes notification after each update.

### Bug fixes

None (first release).

### Breaking changes

None.
