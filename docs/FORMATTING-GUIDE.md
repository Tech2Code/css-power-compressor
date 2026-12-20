# Formatting Guide

Formatting changes layout only: whitespace, line breaks, indentation and optional semicolons. Selectors, values and at-rule parameters keep their tokens, and strings, escapes and comments are copied unchanged. To shrink values as well, choose an optimization level; see the [Compression Guide](COMPRESSION-GUIDE.md).

Every example below is the exact output checked by `tests/unit/printer.test.ts`.

Input used for the first examples:

```css
.box {
  width: 100%;
  color: red;
}

.title {
  font-size: 20px;
}
```

## Mode 1: Full Single-Line Minify

```css
.box{width:100%;color:red}.title{font-size:20px}
```

Everything is on one line, with no optional spaces. The last semicolon of each block is dropped. In this mode the optional space before `(` in at-rules is also dropped: `@media(min-width: 1px){…}`.

## Mode 2: One Rule Per Line

```css
.box { width: 100%; color: red; }
.title { font-size: 20px; }
```

An at-rule that contains rules is one "rule" as well, so it stays on one line:

```css
@media print { .a { x: 1; } .b { y: 2; } }
```

## Mode 3: Structured Media Query

Rules stay on one line. Blocks that contain other blocks, such as `@media`, `@supports`, `@layer` and nested rules, open and close on their own lines. A blank line separates those sections from their neighbors; rules next to each other get no blank line.

```css
.infoPanel { width: 100%; color: red; }

@media (max-width: 899px) {
  .infoPanel { left: 12px; right: 12px; bottom: calc(var(--stripH) + var(--safeB) + 62px); max-height: 34svh; padding: 10px 12px 12px 14px; border-radius: 16px; }
  .infoPanel .panelTitle { margin: 0 30px 6px 0; font-size: 16.8px; }
  .infoPanel .panelText { font-size: 14.4px; line-height: 1.45; }
  .infoPanel .panelMedia { max-height: 18svh; margin-bottom: 8px; }
}
```

Nested at-rules keep their hierarchy and order. A comment stays attached to whatever follows it, and in this mode a comment that follows a rule or block gets a blank line before it, so comments read as section headers (a comment at the start of a block does not):

```css
@media (min-width:1px) {
  .a { x: 1; }

  /* note */
  @supports (display:grid) {
    .b { y: 2; }

    @media print {
      .c { z: 3; }
    }
  }

  .d { w: 4; }
}
```

CSS nesting works the same way: `.a {\n  color: red;\n  &:hover { color: blue; }\n}`.

## Mode 4: Standard Pretty CSS

```css
.box {
  width: 100%;
  color: red;
}
```

- Each selector of a list goes on its own line.
- Rules follow each other without blank lines. `@media` and other blocks that contain rules get one blank line before and after them.
- A value you wrote over several lines (for example `grid-template-areas`) keeps its lines, re-indented. Other modes join such values onto one line.

## Mode 5: Custom

Built from the `cssPowerCompressor.custom.*` settings:

| Setting | Effect |
|---|---|
| `custom.indentStyle` / `custom.indentSize` | Tabs, or 0–8 spaces |
| `custom.singleLine` | Whole stylesheet on one line |
| `custom.declarations` | `perLine` or `inline` (all declarations on the rule's line) |
| `custom.nestedBlocks` | `expanded` or `inline` (media query formatting) |
| `custom.selectorsOnSeparateLines` | Selector line breaks |
| `custom.spaceBeforeBrace` | `.a {` vs `.a{` |
| `custom.spaceAfterColon` | `color: red` vs `color:red`. Also controls `, ` in selector lists and ` !important` |
| `custom.spaceAroundCombinators` | `a > b` vs `a>b` (selector `>`, `+`, `~` only) |
| `custom.blankLinesBetweenRules` | 0–3 |
| `custom.blankLinesAroundBlocks` | 0–3, around sections such as `@media` |
| `custom.blankLineBeforeComments` | blank line before a comment that follows a rule or block |
| `custom.commentSpacing` | `preserve` or `padded` (`/* text */`; `/*!` stays together) |
| `custom.trailingSemicolon` | Keep the `;` after the last declaration |
| `custom.finalNewline` | End with a newline |

Example: tabs, no optional spaces, inline declarations, no blank lines, no trailing semicolons, no final newline:

```css
@media print{
	.a,.b{ x:1; y:2 }
}
.c>.d{ z:3 }
```

## What is always preserved

- Declaration order, `!important`, legacy hacks (`*zoom`, `_height`), escapes (`.\31 23`, `.a\+b`), strings, `url()` and data URLs, and Unicode.
- Empty rules (only optimization removes them).
- Comments. A comment written on the same line as a declaration stays on that line. A comment written on the same line after a whole rule moves to its own line, because it usually introduces what follows.
- Line endings: the document's LF or CRLF is used.

## Custom properties and whitespace

Formatting collapses the whitespace inside a custom property's value: `--x:   2px    3px` becomes `--x: 2px 3px`. A script that reads it with `getPropertyValue()` sees the new text. Strings and comments inside the value are kept as written.

## Selections

With a non-empty selection, only the selection is formatted. If the selection starts in a line's leading whitespace, the result is re-indented to that line's indentation, so you can format the rules inside one `@media` block. Declarations alone (`color: red; top: 0`) can be formatted too; they always keep their semicolons. A selection that is not complete CSS, such as half a rule, is rejected and left unchanged.

## Format Document integration

CSS Power Compressor registers a CSS formatter. Choose it with **Format Document With… → Configure Default Formatter**, or add this to `settings.json`:

```json
"[css]": { "editor.defaultFormatter": "csspowertools.css-power-compressor" }
```

**Format Document**, **Format Selection** and format-on-save then use `cssPowerCompressor.formatMode` with the editor's tab size and spaces/tabs. They never optimize.

Built-in modes indent with your editor's tab size and spaces/tabs. Custom mode uses its own indentation settings.
