import type { FormatMode, Layout } from '../types';

/** The fixed layouts of the four built-in modes. `custom` is built from settings by the caller. */
export function builtInLayout(mode: Exclude<FormatMode, 'custom'>, indent = '  '): Layout {
  switch (mode) {
    case 'minify':
      return {
        indent: '', singleLine: true, spaceBeforeBrace: false, spaceAfterColon: false,
        spaceAroundCombinators: false, selectorsOnSeparateLines: false, leafRules: 'inline',
        nestedBlocks: 'inline', blankLinesBetweenRules: 0, blankLinesAroundBlocks: 0, blankLineBeforeComments: false,
        commentSpacing: 'preserve', trailingSemicolon: false, finalNewline: false,
      };
    case 'oneRulePerLine':
      return {
        indent, singleLine: false, spaceBeforeBrace: true, spaceAfterColon: true,
        spaceAroundCombinators: true, selectorsOnSeparateLines: false, leafRules: 'inline',
        nestedBlocks: 'inline', blankLinesBetweenRules: 0, blankLinesAroundBlocks: 0, blankLineBeforeComments: false,
        commentSpacing: 'preserve', trailingSemicolon: true, finalNewline: true,
      };
    case 'structured':
      return { ...builtInLayout('oneRulePerLine', indent), nestedBlocks: 'expanded', blankLinesAroundBlocks: 1, blankLineBeforeComments: true };
    case 'pretty':
      return {
        indent, singleLine: false, spaceBeforeBrace: true, spaceAfterColon: true,
        spaceAroundCombinators: true, selectorsOnSeparateLines: true, leafRules: 'expanded',
        nestedBlocks: 'expanded', blankLinesBetweenRules: 0, blankLinesAroundBlocks: 1, blankLineBeforeComments: false,
        commentSpacing: 'preserve', trailingSemicolon: true, finalNewline: true,
      };
    default: {
      const unreachable: never = mode;
      throw new Error(`Unknown format mode: ${String(unreachable)}`);
    }
  }
}
