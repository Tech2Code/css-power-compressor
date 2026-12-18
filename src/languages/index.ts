/**
 * Formatting and minification for everything except plain CSS (which has its own engine).
 * Bundled separately as dist/languages/index.js and loaded on first use: Prettier, terser and
 * html-minifier-terser are large, and most sessions never need them.
 */
import { minify as minifyHtml, type Options as HtmlOptions } from 'html-minifier-terser';
import { html as beautifyHtml, type CSSBeautifyOptions, type HTMLBeautifyOptions, type JSBeautifyOptions } from 'js-beautify';
import * as prettier from 'prettier/standalone';
import * as babel from 'prettier/plugins/babel';
import * as estree from 'prettier/plugins/estree';
import * as markdown from 'prettier/plugins/markdown';
import * as postcss from 'prettier/plugins/postcss';
import * as typescript from 'prettier/plugins/typescript';
import * as yaml from 'prettier/plugins/yaml';
import { minify as minifyJs, type MinifyOptions } from 'terser';
import { ParseError } from '../errors';
import type { CommentMode } from '../types';
import { assertSameEjsTags, assertSameEndTags, ejsTags, setAsideEjsElements } from './ejs';
import { LANGUAGES, type CodeFormatOptions, type CodeLanguage } from './meta';

export { ParseError };
export * from './meta';

const PLUGINS = [babel, estree, markdown, postcss, typescript, yaml];

/** Prettier syntax errors carry `loc.start` (1-based line, column). */
function rethrow(error: unknown): never {
  const loc = (error as { loc?: { start?: { line?: number; column?: number } } } | undefined)?.loc?.start;
  if (error instanceof SyntaxError || loc) {
    const reason = String((error as Error).message).split('\n')[0].replace(/\s*\(\d+:\d+\)$/, '');
    throw new ParseError(reason, loc?.line, loc?.column);
  }
  throw error;
}

/**
 * HTML and EJS use js-beautify, the engine of VS Code's built-in HTML formatter. Prettier re-wraps
 * text at printWidth and splits tags (`</b⏎>`), which reads as broken lines. Text is never wrapped here.
 */
function formatMarkup(text: string, ejs: boolean, options: CodeFormatOptions): string {
  const indent = { indent_size: options.tabWidth, indent_with_tabs: options.useTabs, end_with_newline: false };
  // The typings lack the nested js/css options, which stop a blank line before </script> and </style>.
  const config: HTMLBeautifyOptions & { js: JSBeautifyOptions; css: CSSBeautifyOptions } = {
    ...indent,
    end_with_newline: true,
    wrap_line_length: 0,
    max_preserve_newlines: 1,
    indent_inner_html: true,
    extra_liners: [],
    templating: [ejs ? 'erb' : 'none'],
    js: indent,
    css: indent,
  };
  if (!ejs) return beautifyHtml(text, config);
  const tags = ejsTags(text); // also reports an unclosed tag at its real location
  const elements = setAsideEjsElements(text);
  const formatted = elements.restore(beautifyHtml(elements.html, config));
  assertSameEjsTags(tags, formatted);
  assertSameEndTags(text, formatted);
  return formatted;
}

export async function formatCode(text: string, language: CodeLanguage, options: CodeFormatOptions): Promise<string> {
  const { parser } = LANGUAGES[language];
  if (parser === null) return formatMarkup(text, language === 'ejs', options);
  return prettier.format(text, { ...options, parser, plugins: PLUGINS, endOfLine: 'lf' }).catch(rethrow);
}

const LICENSE = /^!|@license|@preserve/i;

/** JSON without the whitespace between tokens; strings are copied as written (escapes, big numbers). */
function minifyJson(text: string): string {
  try {
    JSON.parse(text);
  } catch (error) {
    const match = /position (\d+)/.exec(String(error));
    if (!match) throw new ParseError(String((error as Error).message));
    const before = text.slice(0, Number(match[1]));
    throw new ParseError((error as Error).message.replace(/ in JSON at position.*$/, ''), before.split('\n').length, before.length - before.lastIndexOf('\n'));
  }
  return text.replace(/("(?:[^"\\]|\\.)*")|\s+/g, (_m, str: string | undefined) => str ?? '');
}

async function minifyJavaScript(text: string, comments: CommentMode): Promise<string> {
  // Script mode (no `module: true`): top-level names stay, so globals used by other scripts keep working.
  const options: MinifyOptions = { format: { comments: comments === 'preserveAll' ? 'all' : comments === 'removeAll' ? false : LICENSE } };
  try {
    return (await minifyJs(text, options)).code ?? '';
  } catch (error) {
    const e = error as { message?: string; line?: number; col?: number };
    if (e.line !== undefined) throw new ParseError(e.message ?? 'Syntax error', e.line, (e.col ?? 0) + 1);
    throw error;
  }
}

/**
 * html-minifier-terser reports a parse error with the whole rest of the document. Keep its start,
 * and find it in `source` for a line and column (Go to Error).
 */
async function runHtmlMinifier(text: string, options: HtmlOptions, source: string): Promise<string> {
  try {
    return await minifyHtml(text, options);
  } catch (error) {
    const rest = /^Parse Error: ([\s\S]*)$/.exec(error instanceof Error ? error.message : '')?.[1];
    if (rest === undefined) throw error;
    // The minifier swaps ignored fragments for tab-delimited ids; cut there so they never show.
    const snippet = rest.split('\t')[0].split('\n')[0].slice(0, 40).trim();
    const at = snippet ? source.indexOf(snippet) : -1;
    const hint = /^<[^a-zA-Z!/?]/.test(snippet) ? ' (write a "<" in text as &lt;)' : '';
    const reason = `The HTML minifier could not parse the markup that starts with "${snippet}"${hint}`;
    if (at === -1) throw new ParseError(reason);
    const before = source.slice(0, at);
    throw new ParseError(reason, before.split('\n').length, at - before.lastIndexOf('\n'));
  }
}

async function minifyMarkup(text: string, ejs: boolean, comments: CommentMode): Promise<string> {
  const options: HtmlOptions = {
    collapseWhitespace: true,
    conservativeCollapse: true, // keeps one space where there was whitespace, so inline layout never changes
    collapseBooleanAttributes: true, // `selected`, not `selected="selected"`
    removeComments: comments !== 'preserveAll',
    ignoreCustomComments: comments === 'preserveImportant' ? [/^!/, /@license|@preserve/i] : [],
    minifyCSS: true,
    minifyJS: { format: { comments: comments === 'preserveAll' ? 'all' : comments === 'removeAll' ? false : LICENSE } },
    caseSensitive: true,
    keepClosingSlash: true,
  };
  if (!ejs) return runHtmlMinifier(text, options, text);
  const tags = ejsTags(text);
  const elements = setAsideEjsElements(text);
  // `<%%` is EJS's literal `<%`: kept as a fragment, or the HTML parser stops at it.
  const minified = elements.restore(await runHtmlMinifier(elements.html, { ...options, ignoreCustomFragments: [/<%(?!%)[\s\S]*?%>/, /<%%/] }, text));
  assertSameEjsTags(tags, minified);
  return minified;
}

export async function minifyCode(text: string, language: CodeLanguage, comments: CommentMode): Promise<string> {
  switch (language) {
    case 'javascript':
      return minifyJavaScript(text, comments);
    case 'json':
      return minifyJson(text);
    case 'html':
    case 'ejs':
      return minifyMarkup(text, language === 'ejs', comments);
    default:
      throw new Error(`Minify is not available for ${LANGUAGES[language].label}. It can be formatted.`);
  }
}
