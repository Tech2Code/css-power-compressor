# CSS Power Compressor

Minify, optimize and format CSS inside VS Code. It offers five layouts, including **One Rule Per Line** and **Structured Media Query**, and ten presets. A preview panel shows the result side by side with the original and the bytes saved. Every layout and level preserves the CSS's meaning (AGGRESSIVE is the one level that can change rendering, and says so).

Everything runs locally and offline. Nothing is uploaded, and there is no telemetry.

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

**CSS only.** SCSS and LESS are deliberately not supported. Their syntax (`//` comments, interpolation, mixins, maps, guards) is not CSS, and the optimizer is a CSS optimizer. Running it on them can produce broken output. CSS inside JavaScript or JSX is not treated as CSS.

## How it works

1. **Parse.** PostCSS builds an abstract syntax tree. If parsing fails, the command stops, shows the line and column, and does not change your file.
2. **Optimize (optional).** cssnano 10 runs with exactly the switches the chosen level and overrides allow. Comments are filtered before this step according to your comment setting.
3. **Print.** The extension's own printer lays the tree out in the chosen mode. It changes only whitespace and optional semicolons. Strings, escapes and comments are copied byte for byte.
4. **Verify.** The output is parsed again. If it does not parse, nothing is applied.

### Formatting vs. minification

- **Formatting** (level *None*) changes only layout. Selectors, values and rules stay exactly as written.
- **Minification** uses the single-line layout and an optimization level, which rewrites values and rules into shorter equivalents.

The two choices combine freely. For example, you can run Advanced optimization with the Pretty layout.

## Opening it

| Where | What |
|---|---|
| Editor title bar | The CSS Power Compressor icon, top right, appears on `.css` files and opens the action menu. |
| Keyboard | `Ctrl+Alt+Shift+C` (`Cmd+Alt+Shift+C` on macOS) opens the action menu. |
| Right-click in a CSS editor | **CSS Power Compressor** submenu. |
| Command Palette | Commands start with **CSS Power Compressor:**. |
| Format Document / Format Selection | Works after you choose CSS Power Compressor as the CSS formatter. Formatting only, never optimization. |

In the action menu, the eye button next to a preset previews it before anything is applied.

### Commands

`Show Actions…`, `Open Panel`, `Minify CSS`, `Format CSS`, `One Rule Per Line`, `Structured Media Query`, `Custom Formatting`, `Compress with Current Preset`, `Apply Preset…`, `Preview Changes`, `Manage Custom Presets…`, `Open Backup…`, `Restore Defaults`, `Open Documentation`.

If text is selected, commands work on the selection only and keep its indentation. Otherwise they work on the whole file.

### Keyboard shortcuts

| Action | Windows / Linux | macOS |
|---|---|---|
| Show actions | `Ctrl+Alt+Shift+C` | `Cmd+Alt+Shift+C` |
| Minify CSS | `Ctrl+Alt+Shift+M` | `Cmd+Alt+Shift+M` |
| Structured Media Query | `Ctrl+Alt+Shift+S` | `Cmd+Alt+Shift+S` |
| Preview Changes | `Ctrl+Alt+Shift+P` | `Cmd+Alt+Shift+P` |

The shortcuts are active only in CSS editors. The test suite checks that they do not collide with VS Code's default keybindings. You can change them in **Keyboard Shortcuts**.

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

Full list: `docs/SETTINGS.md`. The extension writes only to user settings, never to workspace settings.

## Install from a VSIX

```powershell
code --install-extension .\dist\css-power-compressor-1.1.2.vsix
```

Or, in VS Code: **Extensions** view → **…** (More Actions) → **Install from VSIX…** → pick the file.

## Updating

- **Marketplace installs** are updated by VS Code automatically.
- **VSIX installs are not updated automatically.** To update, install the newer `.vsix` the same way. It replaces the old version, and your settings and presets are kept.

After an update, one notification links to the release notes. You can turn it off with `showReleaseNotes`. Details are in `docs/INSTALLATION.md`.

## Known limitations

- CSS only (see above).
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
