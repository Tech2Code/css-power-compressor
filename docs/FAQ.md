# FAQ

**Where is the button?**
At the top right of the editor, when a supported file (CSS, JavaScript, TypeScript, JSON, YAML, Markdown, HTML, EJS, SCSS, Less) is active. You can also press `Shift+Alt+X` (`Shift+Option+X` on macOS), or right-click and choose **CSS Power Compressor**.

**What is the difference between Format and Minify?**
Format changes only whitespace and line breaks. Minify puts everything on one line *and* optimizes values and rules (colors, units, shorthands, …) at the chosen level.

**Will minifying break my CSS?**
The None through Advanced levels only make equivalent rewrites. The tests check this by comparing computed styles in a real browser. Aggressive can change rendering when your CSS is shared with other files or scripts, and the UI says so.

**Can I undo?**
Yes. Every operation is one undo step. Before optimizations, a backup is also saved (**CSS Power Compressor: Open Backup…**).

**My file has a syntax error. What happens?**
Nothing is changed. You get the line and column and a **Go to Error** button.

**Does it support SCSS or LESS?**
It formats them with Prettier. It does not minify them, on purpose: their syntax is not CSS, and running a CSS optimizer on it can break it. Compile them to CSS and minify that.

**Which other files does it handle?**
JavaScript, JSX, TypeScript, TSX, JSON, YAML, Markdown, HTML and EJS. All of them are formatted; JavaScript, JSON, HTML and EJS can also be minified. See "Other languages" in the README.

**Will formatting or minifying break my EJS tags?**
No. Every `<% %>` tag is kept exactly as written and in the same order, and this is checked before anything is applied. Script and style blocks that contain EJS are left exactly as written. A template that opens an element inside two `<% if %>` branches is formatted without adding a closing tag; this is checked too.

**HTML formatting broke my text onto several lines. Why?**
That was 2.0.0, which used Prettier for HTML; Prettier re-wraps text at the print width. Since 2.0.1, HTML and EJS use js-beautify, the engine of VS Code's own HTML formatter, and text is never re-wrapped.

**Does it use my `.prettierrc`?**
Yes, if it is JSON (`.prettierrc`, `.prettierrc.json` or a `"prettier"` key in `package.json`) and inside the workspace folder. YAML or JavaScript configs and `overrides` are not read.

**Why didn't `--brand: #ffffff` become `#fff`?**
Custom property values are preserved by default, because scripts can read them as text. Turn on `customProperties` (or use Aggressive) to optimize them.

**Why is `rgba(0,0,0,0)` written as `#0000` and not `transparent`?**
The output depends on your browser targets. To control it, set `cssPowerCompressor.browserslist`, or switch the color toggles in `optimization.overrides`.

**How do I keep my section comments in production output?**
Use comments mode `preserveImportant` and add a pattern such as `^Section:` to `comments.preservePatterns`. Or start the comment with `/*!`.

**Can I make it my Format Document formatter?**
Yes: `"[css]": { "editor.defaultFormatter": "csspowertools.css-power-compressor" }`. Format Document then uses `formatMode` and never optimizes.

**Can it format only part of a file?**
Yes. Select the rules and run any command. The result keeps the selection's indentation.

**Does it send my code anywhere?**
No. It works offline, makes no network requests and has no telemetry.

**Why didn't my VSIX install update itself?**
Extensions installed from a VSIX are not updated from the Marketplace automatically. Install the newer VSIX; see [INSTALLATION.md](INSTALLATION.md).

**It's slow on a huge file.**
Files over `performance.largeFileThresholdKB` run in a background worker thread with a progress notification; Cancel stops the work immediately. Formatting is fast. Optimizing several megabytes can take a few seconds.
