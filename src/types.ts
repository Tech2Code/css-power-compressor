/** Layout modes. `custom` reads its layout from the user's `custom.*` settings. */
export type FormatMode = 'minify' | 'oneRulePerLine' | 'structured' | 'pretty' | 'custom';

/** Optimization levels, from no value/rule changes (`none`) to opt-in risky ones (`aggressive`). */
export type OptimizationLevel = 'none' | 'conservative' | 'standard' | 'advanced' | 'aggressive';

/** `preserveImportant` keeps `/*! … *\/` comments, `@license`/`@preserve` comments and user patterns. */
export type CommentMode = 'preserveAll' | 'preserveImportant' | 'removeAll';

/** How a stylesheet is laid out. Every field changes whitespace only, never meaning. */
export interface Layout {
  /** One indentation step, e.g. two spaces or a tab. */
  indent: string;
  /** Emit everything on one line with no optional whitespace. */
  singleLine: boolean;
  spaceBeforeBrace: boolean;
  spaceAfterColon: boolean;
  /** `a > b` instead of `a>b`. */
  spaceAroundCombinators: boolean;
  /** Put each selector of a list on its own line (expanded rules only). */
  selectorsOnSeparateLines: boolean;
  /** Rules that contain only declarations: one declaration per line, or all on the rule's line. */
  leafRules: 'expanded' | 'inline';
  /** Blocks that contain other blocks (`@media`, nested rules): opened on their own lines, or kept on one line. */
  nestedBlocks: 'expanded' | 'inline';
  blankLinesBetweenRules: number;
  /** Blank lines before and after an expanded block such as `@media`. */
  blankLinesAroundBlocks: number;
  /** A blank line before a comment that follows a rule or block (comments as section headers). */
  blankLineBeforeComments: boolean;
  /** `preserve` keeps comment padding as written; `padded` normalizes to `/* text *\/`. */
  commentSpacing: 'preserve' | 'padded';
  /** Keep the `;` after the last declaration of a block. */
  trailingSemicolon: boolean;
  finalNewline: boolean;
}

/** User-facing optimization switches. Each maps to one or more cssnano transforms (see compressor/optimizer.ts). */
export const OPTIMIZER_TOGGLES = [
  'whitespace',
  'emptyRules',
  'charset',
  'colorHex',
  'colorRgb',
  'colorHsl',
  'colorNames',
  'colorTransparent',
  'numbersAndUnits',
  'quotes',
  'urls',
  'fonts',
  'valueNormalization',
  'selectors',
  'atRuleParams',
  'calc',
  'duplicatesAndShorthands',
  'mergeRules',
  'overridden',
  'customProperties',
  'unusedAtRules',
  'identifiers',
  'zindex',
] as const;

export type OptimizerToggle = (typeof OPTIMIZER_TOGGLES)[number];
export type OptimizerOverrides = Partial<Record<OptimizerToggle, boolean>>;

export interface TransformOptions {
  layout: Layout;
  level: OptimizationLevel;
  overrides?: OptimizerOverrides;
  comments: CommentMode;
  /** Regular expressions; a comment matching one is kept under `preserveImportant`. */
  preserveCommentPatterns?: readonly string[];
  /** Browserslist query. Empty: the project's browserslist config when `from` is set, else `defaults`. */
  browserslist?: string;
  /** File path, used to find the project's browserslist config. Only pass it for trusted workspaces. */
  from?: string;
}

export interface TransformResult {
  output: string;
  originalBytes: number;
  outputBytes: number;
  /** Non-fatal notes, e.g. an invalid comment pattern that was ignored. */
  warnings: string[];
}

/** A named combination of layout, optimization level and comment policy. */
export interface Preset {
  id: string;
  label: string;
  description: string;
  mode: FormatMode;
  level: OptimizationLevel;
  /** Omitted: use the `comments.mode` setting. */
  comments?: CommentMode;
  overrides?: OptimizerOverrides;
  builtIn: boolean;
}
