# Compression Guide

Compression = the single-line layout + an **optimization level**, with optional per-switch **overrides**. Optimization is done by cssnano 10. All optimizations are AST-based. Comments are filtered by the extension itself before cssnano runs.

## Levels

| Level | Adds | Risk |
|---|---|---|
| **None** | Nothing; layout only | None |
| **Conservative** | Whitespace inside values, empty rules, `@charset` | None |
| **Standard** | Colors, numbers/zeros/units, quotes, `url()`, fonts, other value normalization, selectors, `@media` parameters | None for valid CSS |
| **Advanced** (maximum safe) | `calc()` reduction, duplicates and shorthands, rule merging, overridden at-rules | None for valid CSS. Cascade order and specificity are preserved |
| **Aggressive** | Custom property values, unused at-rule removal, identifier renaming, z-index rebasing | **Can change rendering** |

Each level includes everything from the levels above it. Presets set their own level (see README). **Minify CSS** and the **Custom Preset** use `cssPowerCompressor.optimization.level` (default `advanced`).

## Switches

Defaults show the first level where a switch is on. Change any switch for one run in the panel (**Advanced optimizations**), or permanently with `cssPowerCompressor.optimization.overrides`, e.g.:

```json
"cssPowerCompressor.optimization.overrides": { "colorNames": false, "mergeRules": false }
```

Overrides apply only when the level is not `none`.

| Switch | Group | On from | What it does | cssnano transform |
|---|---|---|---|---|
| `whitespace` | General | Conservative | `rgba(0, 0, 0)` → `rgba(0,0,0)`. Layout whitespace is controlled by the format mode. | normalizeWhitespace |
| `emptyRules` | General | Conservative | Removes `.a{}` and `@media x{}` | discardEmpty |
| `charset` | General | Conservative | Keeps a single `@charset` at the top, only when needed | normalizeCharset |
| `colorHex` | Colors | Standard | Colors may be written as (short) hex: `#ff0000` → `#f00` | colormin `hex` |
| `colorRgb` | Colors | Standard | Colors may be written as `rgb()`/`rgba()` when shorter | colormin `rgb` |
| `colorHsl` | Colors | Standard | Colors may be written as `hsl()` when shorter | colormin `hsl` |
| `colorNames` | Colors | Standard | `#ff0000` → `red` when shorter | colormin `name` |
| `colorTransparent` | Colors | Standard | `rgba(0,0,0,0)` → `transparent` where the targets support it | colormin `transparent` |
| `numbersAndUnits` | Values | Standard | `0.50` → `.5`, `0px` → `0` where safe, `500ms` → `.5s` | convertValues |
| `quotes` | Values | Standard | Normalizes string quotes (`'a'` → `"a"`) | normalizeString |
| `urls` | Values | Standard | `url("a.png")` → `url(a.png)` when safe | normalizeUrl |
| `fonts` | Values | Standard | `font-weight: bold` → `700`; unquotes safe family names | minifyFontValues |
| `valueNormalization` | Values | Standard | Gradients, positions, transforms, timing functions, `display`, `unicode-range`, `initial`, shorthand value order | minifyGradients, normalizePositions, normalizeRepeatStyle, reduceTransforms, normalizeTimingFunctions, normalizeDisplayValues, normalizeUnicode, reduceInitial, orderedValues |
| `selectors` | Rules | Standard | Minifies selectors; removes duplicates in a list | minifySelectors, uniqueSelectors |
| `atRuleParams` | Rules | Standard | `@media (max-width : 10px)` → `(max-width:10px)` | minifyParams |
| `calc` | Values | Advanced | `calc(10px + 20px)` → `30px`; `calc(100% - 20px)` stays | calc |
| `duplicatesAndShorthands` | Rules | Advanced | Removes duplicate declarations; merges `margin-top…left` into `margin` | merge |
| `mergeRules` | Rules | Advanced | Merges adjacent rules with the same selector or declarations (requires `duplicatesAndShorthands`) | merge `rules` |
| `overridden` | Rules | Advanced | Drops at-rules such as `@keyframes` that a later one of the same name overrides | discardOverridden |
| `customProperties` ⚠ | Risky | Aggressive | Also minifies colors and units inside `--custom-properties` | colormin/convertValues `transformCustomProperties` |
| `unusedAtRules` ⚠ | Risky | Aggressive | Removes `@keyframes`, `@font-face`, `@counter-style` not used in this file | discardUnused |
| `identifiers` ⚠ | Risky | Aggressive | Renames/merges `@keyframes` and counter names (`spin` → `a`) | reduceIdents, mergeIdents |
| `zindex` ⚠ | Risky | Aggressive | Rebases z-index: `100, 200` → `1, 2` | zindex |

### Why the risky switches are risky

Each assumes the stylesheet is self-contained:

- **identifiers:** HTML, JavaScript or another stylesheet that references `animation-name: spin` breaks when `spin` is renamed.
- **unusedAtRules:** a `@font-face` or `@keyframes` used only by another file is deleted.
- **zindex:** values are rebased relative to this file only, so stacking against other files' z-index values can change.
- **customProperties:** `getPropertyValue('--brand')` returns different text (`#fff` instead of `#ffffff`). Rendering is the same.

Aggressive is never the default. Review its output in the panel before applying.

## Comments

| `comments.mode` | Keeps |
|---|---|
| `preserveAll` (default) | Everything, including comments inside selectors and values (unless an optimization rewrites that value) |
| `preserveImportant` | `/*! … */`, comments containing `@license` or `@preserve`, and comments matching `comments.preservePatterns` |
| `removeAll` | Nothing, license comments included |

`comments.preservePatterns` are JavaScript regular expressions tested against the comment text without `/*` `*/`, trimmed. Example: `^Section:` keeps `/* Section: Header */`. Invalid patterns are reported and ignored. The **Production CSS** preset uses `preserveImportant`.

## Browser targets

Color, unit, selector and `@media` optimizations only produce forms your target browsers support (for example alpha hex `#0000` or `:is()`). Targets come from:

1. `cssPowerCompressor.browserslist`, if set (e.g. `> 0.5%, last 2 versions`).
2. Otherwise the project's browserslist configuration (`.browserslistrc` or `package.json`), found from the file's location. This happens **only in trusted workspaces**.
3. Otherwise browserslist `defaults`.

## Verified behavior

The browser test suite renders a realistic stylesheet and a modern-CSS stylesheet in headless Edge or Chrome, at 375 px and 1280 px wide. It does this for every level and checks that every computed style of every element and `::before`/`::after` is unchanged. Aggressive is checked with `animation-name`, `z-index` and custom properties excluded, since it changes those by design. See [TESTING.md](TESTING.md).
