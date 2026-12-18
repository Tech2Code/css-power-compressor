# Security Policy

## Reporting a vulnerability

Please do not open a public issue. Open a **private security advisory** on the project's repository instead, with steps to reproduce. We aim to confirm the report within a week.

## Supported versions

Only the latest released version gets security fixes.

## Threat model and design

| Concern | How it is handled |
|---|---|
| Network | None. The extension makes no network requests and sends no telemetry. It works fully offline. |
| Running workspace code | Never. cssnano always gets inline options, so it never loads a `cssnano.config.js`. The project's browserslist configuration, which can reference shareable configs in `node_modules`, is read only in **trusted** workspaces. In untrusted workspaces the extension runs in limited mode (`capabilities.untrustedWorkspaces: limited`) and uses the `defaults` targets or the `cssPowerCompressor.browserslist` setting. |
| Webview | Strict Content Security Policy (`default-src 'none'`). Scripts load only from the extension's `media/` folder and only with a fresh random nonce. There are no inline scripts or styles. Text is inserted with `textContent` or `value`, never `innerHTML`. Local resources are limited to `media/`. |
| Webview messages | Messages from the webview are treated as untrusted. Each message type and field is validated against fixed lists. Unknown or malformed messages are ignored. |
| File changes | Your file changes only after an explicit action (a command, a menu item, Apply in the panel, or Format Document). Invalid CSS is never changed. Output that does not parse again is never applied. If the document changed during processing, nothing is applied. |
| Backups | Stored in the extension's private global storage, outside your workspace. Only the newest 20 are kept. |
| Settings | Written only to user (global) settings, only when you save a preset or restore defaults. Workspace settings are never written. Custom presets read from settings are validated. |
| Comment patterns | User-supplied regular expressions are compiled with error handling. An invalid pattern is reported and ignored. |
| Updates | There is no custom updater. Updates come only from the VS Code Marketplace, or from a VSIX you install yourself. |
| Dependencies | Runtime dependencies are PostCSS and cssnano, bundled into one file. Run `npm audit` before each release. |
