# Changelog

All notable changes to this extension are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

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
