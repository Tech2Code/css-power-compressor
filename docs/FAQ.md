# FAQ

**Where is the button?**
At the top right of the editor, but only when a `.css` file is active. You can also press `Ctrl+Alt+Shift+C` (`Cmd+Alt+Shift+C` on macOS), or right-click and choose **CSS Power Compressor**.

**What is the difference between Format and Minify?**
Format changes only whitespace and line breaks. Minify puts everything on one line *and* optimizes values and rules (colors, units, shorthands, …) at the chosen level.

**Will minifying break my CSS?**
The None through Advanced levels only make equivalent rewrites. The tests check this by comparing computed styles in a real browser. Aggressive can change rendering when your CSS is shared with other files or scripts, and the UI says so.

**Can I undo?**
Yes. Every operation is one undo step. Before optimizations, a backup is also saved (**CSS Power Compressor: Open Backup…**).

**My file has a syntax error. What happens?**
Nothing is changed. You get the line and column and a **Go to Error** button.

**Does it support SCSS or LESS?**
No, on purpose. Their syntax is not CSS, and running a CSS optimizer on it can break it.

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
