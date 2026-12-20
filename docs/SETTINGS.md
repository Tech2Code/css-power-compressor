# Settings

All settings start with `cssPowerCompressor.`. Open them with **Settings → Extensions → CSS Power Compressor**, or with the **Settings** item in the action menu. The extension writes only to *user* settings (when you save presets or run Restore Defaults), never to workspace settings.

## General

| Setting | Default | Description |
|---|---|---|
| `defaultPreset` | `production` | Preset used by **Compress with Current Preset**, **Preview Changes** and **Open Panel**. One of `readable`, `oneRulePerLine`, `structured`, `preserveEverything`, `minimal`, `standard`, `maximumSafe`, `production`, `aggressive`, `custom`. |
| `formatMode` | `pretty` | Layout used by **Format CSS** and by VS Code's Format Document / Format Selection: `pretty`, `oneRulePerLine`, `structured`, `minify`, `custom`. Formatting never optimizes. |
| `optimization.level` | `advanced` | Level used by **Minify CSS** and the **Custom Preset**: `none`, `conservative`, `standard`, `advanced`, `aggressive`. |
| `optimization.overrides` | `{}` | Per-switch `true`/`false` on top of the level's defaults. Applies whenever the level is not `none`. Keys: `whitespace`, `emptyRules`, `charset`, `colorHex`, `colorRgb`, `colorHsl`, `colorNames`, `colorTransparent`, `numbersAndUnits`, `quotes`, `urls`, `fonts`, `valueNormalization`, `calc`, `selectors`, `atRuleParams`, `duplicatesAndShorthands`, `mergeRules`, `overridden`, `customProperties`, `unusedAtRules`, `identifiers`, `zindex`. See the [Compression Guide](COMPRESSION-GUIDE.md). |
| `comments.mode` | `preserveAll` | For presets that do not set their own: `preserveAll`, `preserveImportant` (`/*! */`, `@license`, `@preserve`, patterns), `removeAll`. Also used when minifying JavaScript, HTML and EJS. The built-in format-only presets always keep every comment, whatever this says. |
| `comments.preservePatterns` | `[]` | Regular expressions. Under `preserveImportant`, a comment whose trimmed text matches one is kept. Example: `^Section:`. |
| `browserslist` | `""` | Browser targets as a browserslist query. Empty: the project's browserslist configuration (trusted workspaces only), otherwise `defaults`. |
| `previewBeforeApply` | `false` | Open the preview panel instead of applying directly (CSS). In other languages, show a diff with Apply / Discard. |
| `backup.enabled` | `true` | Before an optimization (not plain formatting) is applied, save the previous content to the extension's private storage. The newest 20 are kept; open them with **Open Backup…**. |
| `performance.largeFileThresholdKB` | `500` | Inputs larger than this show a progress notification with Cancel. In other languages the limit is 100 KB at most, because Prettier is slower. |
| `performance.maxFileSizeKB` | `10240` | Inputs larger than this ask for confirmation first. |
| `customPresets` | `[]` | Your saved presets: `{ "name", "mode", "level", "comments"?, "overrides"? }`. Managed from the panel and **Manage Custom Presets…**. Invalid entries are ignored. |
| `showReleaseNotes` | `true` | After an update, show one notification linking to the release notes. |

## Other languages (Prettier)

These apply to the languages formatted with Prettier: SCSS, Less, JavaScript, JSX, TypeScript, TSX, JSON, YAML and Markdown. The editor's indentation (tab size, spaces or tabs) is always used as the base. HTML and EJS use only the editor's indentation and never wrap text.

| Setting | Default | Description |
|---|---|---|
| `code.printWidth` | `80` | Line length to wrap at. |
| `code.singleQuote` | `false` | Single quotes in JavaScript and TypeScript. |
| `code.semi` | `true` | Semicolons at the end of statements. |
| `code.trailingComma` | `all` | `all`, `es5` or `none`. JSON with Comments gets trailing commas only when the file already has one. |
| `code.joinPreformattedLines` | `false` | HTML and EJS: when formatting, also join the lines inside `<pre>`, `<textarea>` and elements whose CSS is `white-space: pre`, `pre-wrap`, `pre-line` or `break-spaces`. Line breaks become spaces; other spaces stay. **This changes what the page shows**, because a line break is part of the text there. Other text is always joined in HTML. |
| `code.useProjectPrettierConfig` | `true` | Use the nearest JSON Prettier config (`.prettierrc`, `.prettierrc.json`, `package.json` `"prettier"`) between the file and its workspace folder; its values win over the settings above. `overrides` is ignored. |

## Custom layout (`formatMode: custom`, **Custom Formatting**, Custom Preset)

| Setting | Default | Description |
|---|---|---|
| `custom.indentStyle` | `space` | `space` or `tab` |
| `custom.indentSize` | `2` | Spaces per level (0–8) |
| `custom.singleLine` | `false` | Whole stylesheet on one line |
| `custom.declarations` | `perLine` | `perLine` or `inline` (on the rule's line) |
| `custom.nestedBlocks` | `expanded` | `expanded` or `inline` (`@media` and nested blocks) |
| `custom.selectorsOnSeparateLines` | `true` | Each selector of a list on its own line |
| `custom.spaceBeforeBrace` | `true` | `.a {` instead of `.a{` |
| `custom.spaceAfterColon` | `true` | `color: red`; also `, ` in selector lists and ` !important` |
| `custom.spaceAroundCombinators` | `true` | `a > b` instead of `a>b` |
| `custom.blankLinesBetweenRules` | `1` | 0–3 |
| `custom.blankLinesAroundBlocks` | `1` | 0–3, around sections such as `@media` |
| `custom.blankLineBeforeComments` | `false` | Blank line before a comment that follows a rule or block |
| `custom.commentSpacing` | `preserve` | `preserve` or `padded` (`/* text */`) |
| `custom.trailingSemicolon` | `true` | Keep the `;` after the last declaration |
| `custom.finalNewline` | `true` | End the output with a newline |

## Using it as the CSS formatter

```json
"[css]": { "editor.defaultFormatter": "csspowertools.css-power-compressor" }
```

The same works for the other languages, for example `"[javascript]"`, `"[html]"`, `"[ejs]"`, `"[json]"`, `"[yaml]"`. Format Document never minifies.

## Resetting

**CSS Power Compressor: Restore Defaults** resets all of these in your user settings. You can choose to keep your custom presets. Workspace settings are not touched.
