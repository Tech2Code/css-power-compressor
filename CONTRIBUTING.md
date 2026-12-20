# Contributing

## Setup

Requirements: Node.js 20 or newer, and VS Code. The browser tests also need Microsoft Edge or Google Chrome.

```bash
npm install
npm run compile
```

To try the extension, open the folder in VS Code and press `F5` (Run Extension). This uses `dist/extension.js`, so run `npm run bundle` first.

## Scripts

| Script | What it does |
|---|---|
| `npm run compile` | Type-checks and compiles `src/` and `tests/` to `out/` (used by the tests). |
| `npm run bundle` | Bundles the extension with esbuild into `dist/extension.js` (what ships). |
| `npm run lint` | Runs ESLint on `src`, `tests` and `media/panel.js`. |
| `npm run test:unit` | Runs the engine unit tests: scanner, printer, optimizer, engine, compatibility. |
| `npm run test:corpus` | Runs format and minify for every language on large, tiny, empty, CRLF, Unicode, minified and malformed inputs; checks idempotency and that nothing valid is refused. |
| `npm run test:browser` | Compares computed styles and pixels in headless Edge or Chrome (set `BROWSER_PATH` to use another browser). |
| `npm run test:integration` | Runs the extension inside a downloaded VS Code. Set `VSCODE_VERSION` to pick a build, or `EXTENSION_PATH` to test an unpacked VSIX. |
| `npm run perf` | Times and measures memory on generated stylesheets of increasing size. |
| `npm run package` | Builds `dist/css-power-compressor-<version>.vsix`. |

## Project layout

```text
src/
  extension.ts          activation, commands, action menu, preset management, format providers
  engine.ts             parse → comments → optimize → print → reparse check
  types.ts              shared types and the list of optimizer toggles
  presets.ts            built-in presets, validation of user presets
  formatter/            layouts.ts (built-in layouts), printer.ts, scan.ts (string-aware helpers)
  compressor/           optimizer.ts (levels → cssnano options), toggleInfo.ts (labels, docs)
  commands/run.ts       targets, applying edits, progress, errors, backups
  config/settings.ts    reading/writing settings
  ui/panel.ts           preview webview (HTML, CSP, message handling)
  utils/backup.ts       backups in the extension's global storage
media/                  icons, webview script and styles, walkthrough pages
tests/unit|browser|integration|fixtures|perf
docs/                   user and contributor documentation
```

## Adding an optimizer toggle

1. Add the id to `OPTIMIZER_TOGGLES` in `src/types.ts`.
2. In `src/compressor/optimizer.ts`, map it to cssnano transforms in `PLUGINS` (or handle it specially), and add it to the level list where it should default on. If it can change rendering, add it to `RISKY_TOGGLES` and enable it only at `aggressive`.
3. Add its label and description to `src/compressor/toggleInfo.ts`. The panel picks it up from there.
4. Add it to `cssPowerCompressor.optimization.overrides` in `package.json`.
5. Add a test in `tests/unit/optimizer.test.ts` that enables only this toggle. If it touches values that browsers render, run `npm run test:browser`.
6. Document it in `docs/COMPRESSION-GUIDE.md` and `docs/SETTINGS.md`.

## Rules

- **Every bug fix ships with a regression test** that fails without the fix.
- Formatting must never change meaning. Optimizations that can change rendering are allowed only at the Aggressive level and must be documented as risky.
- The extension must work offline. Do not add network calls, telemetry, or code that loads files from the workspace.
- Before opening a pull request, run `npm run compile`, `npm run lint`, `npm run test:unit`, `npm run test:corpus`, `npm run bundle` and `npm run test:integration` (CI runs the same on Linux and Windows). Run `npm run test:browser` when an optimization changes.
- Update `CHANGELOG.md` under an *Unreleased* heading.
