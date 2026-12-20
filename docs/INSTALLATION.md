# Installation and Updates

Requires VS Code 1.90 or newer, on Windows, macOS or Linux. The extension is pure JavaScript, so one VSIX works on every platform.

## Install from a VSIX

**Command line:**

```powershell
code --install-extension .\dist\css-power-compressor-2.1.0.vsix
```

**Inside VS Code:** open the **Extensions** view (`Ctrl+Shift+X`), click **…** (More Actions) at the top, choose **Install from VSIX…**, and pick the file.

## Verify

1. Run `code --list-extensions --show-versions` and look for `csspowertools.css-power-compressor@2.1.0`.
2. Open any `.css` file. The CSS Power Compressor icon appears at the top right of the editor.
3. Run **CSS Power Compressor: Minify CSS** from the Command Palette.

## Uninstall

```powershell
code --uninstall-extension csspowertools.css-power-compressor
```

Or use the Extensions view: right-click the extension and choose **Uninstall**. Your settings remain in `settings.json` until you remove them. To reset them first, run **CSS Power Compressor: Restore Defaults**.

## Updating

| How it was installed | How it updates |
|---|---|
| VS Code Marketplace | VS Code updates it automatically (unless you turned off extension auto-update). |
| VSIX file | **Not automatically.** Install the newer `.vsix` the same way; it replaces the old version and keeps your settings and presets. |

If the same extension id is later published to and installed from the Marketplace, VS Code can update it from there.

After an update, CSS Power Compressor shows one notification with a **What's New** link to the changelog. Turn it off with `cssPowerCompressor.showReleaseNotes`. There is no custom updater, and the extension never downloads anything.

## Building the VSIX yourself

```bash
npm install
npm run package        # → dist/css-power-compressor-<version>.vsix
```

## Publishing to the Marketplace (maintainers)

1. Create a publisher at <https://marketplace.visualstudio.com/manage>. Set `"publisher"` in `package.json` to that id. The id `csspowertools` is a placeholder until it is registered.
2. Add a `repository` field to `package.json`.
3. Create an Azure DevOps personal access token with the *Marketplace → Manage* scope, then run `npx vsce login <publisher>`.
4. Bump the version (`npm version patch|minor|major`) and add the release notes to `CHANGELOG.md`.
5. Run `npx vsce publish`, or upload the VSIX on the management page.

**Pre-releases:** run `npx vsce package --pre-release` or `npx vsce publish --pre-release`. Marketplace pre-release versions should use an odd minor number (for example 1.1.x), with stable releases on even minors. Users opt in with **Switch to Pre-Release Version** on the extension page.

Follow semantic versioning: patch for fixes, minor for features, major for breaking changes. Breaking changes are listed under **Breaking changes** in the changelog.
