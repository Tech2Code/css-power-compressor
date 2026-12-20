/** Language table without Prettier or the minifiers, so the extension can import it eagerly. `parser: null`: js-beautify, not Prettier. */
export const LANGUAGES = {
  scss: { label: 'SCSS', parser: 'scss', minify: false },
  less: { label: 'Less', parser: 'less', minify: false },
  javascript: { label: 'JavaScript', parser: 'babel', minify: true },
  javascriptreact: { label: 'JSX', parser: 'babel', minify: false },
  typescript: { label: 'TypeScript', parser: 'typescript', minify: false },
  typescriptreact: { label: 'TSX', parser: 'typescript', minify: false },
  json: { label: 'JSON', parser: 'json', minify: true },
  jsonc: { label: 'JSON with Comments', parser: 'jsonc', minify: false },
  yaml: { label: 'YAML', parser: 'yaml', minify: false },
  markdown: { label: 'Markdown', parser: 'markdown', minify: false },
  html: { label: 'HTML', parser: null, minify: true },
  ejs: { label: 'EJS', parser: null, minify: true },
} as const;

/** CRLF and lone CR to LF: verification and formatting work in LF so Windows files compare equal. */
export const toLf = (text: string): string => text.replace(/\r\n?/g, '\n');

export type CodeLanguage = keyof typeof LANGUAGES;

/** VS Code language id → handled language. Any *.ejs file is EJS, whatever language id it was given. */
export function languageFor(languageId: string, fileName: string): CodeLanguage | undefined {
  if (/\.ejs$/i.test(fileName)) return 'ejs';
  return Object.hasOwn(LANGUAGES, languageId) ? (languageId as CodeLanguage) : undefined;
}

/** Prettier options a user may set; anything else (plugins, parser, overrides) is ignored. */
export interface CodeFormatOptions {
  tabWidth: number;
  useTabs: boolean;
  printWidth?: number;
  singleQuote?: boolean;
  semi?: boolean;
  trailingComma?: 'all' | 'es5' | 'none';
  bracketSpacing?: boolean;
  arrowParens?: 'always' | 'avoid';
  proseWrap?: 'always' | 'never' | 'preserve';
  htmlWhitespaceSensitivity?: 'css' | 'strict' | 'ignore';
  quoteProps?: 'as-needed' | 'consistent' | 'preserve';
  jsxSingleQuote?: boolean;
  bracketSameLine?: boolean;
  singleAttributePerLine?: boolean;
  /** HTML/EJS only, not a Prettier option: also join the lines of <pre>, <textarea> and elements with CSS `white-space: pre…` (changes what the page shows). */
  joinPreformattedLines?: boolean;
}

export const PRETTIER_OPTION_KEYS: readonly (keyof CodeFormatOptions)[] = [
  'tabWidth', 'useTabs', 'printWidth', 'singleQuote', 'semi', 'trailingComma', 'bracketSpacing', 'arrowParens',
  'proseWrap', 'htmlWhitespaceSensitivity', 'quoteProps', 'jsxSingleQuote', 'bracketSameLine', 'singleAttributePerLine',
];

/** The `type` values of a <script> that holds JavaScript (an absent type counts too). One list for the formatter and the verifier, so they cannot drift. */
export const JS_SCRIPT_TYPES: readonly string[] = ['', 'text/javascript', 'application/javascript', 'text/ecmascript', 'application/ecmascript', 'module'];
