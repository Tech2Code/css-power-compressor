/**
 * Formatting and minification for everything except plain CSS (which has its own engine).
 * Bundled separately as dist/languages/index.js and loaded on first use: Prettier, terser and
 * html-minifier-terser are large, and most sessions never need them.
 */
import { minify as minifyHtml, type Options as HtmlOptions } from 'html-minifier-terser';
import * as prettier from 'prettier/standalone';
import * as babel from 'prettier/plugins/babel';
import * as estree from 'prettier/plugins/estree';
import * as html from 'prettier/plugins/html';
import * as markdown from 'prettier/plugins/markdown';
import * as postcss from 'prettier/plugins/postcss';
import * as typescript from 'prettier/plugins/typescript';
import * as yaml from 'prettier/plugins/yaml';
import { minify as minifyJs, type MinifyOptions } from 'terser';
import { ParseError } from '../errors';
import type { CommentMode } from '../types';
import { assertSameEndTags, ejsTags, protectEjs, setAsideEjsElements } from './ejs';
import { LANGUAGES, type CodeFormatOptions, type CodeLanguage } from './meta';

export { ParseError };
export * from './meta';

const PLUGINS = [babel, estree, html, markdown, postcss, typescript, yaml];

/** Prettier syntax errors carry `loc.start` (1-based line, column). */
function rethrow(error: unknown): never {
  const loc = (error as { loc?: { start?: { line?: number; column?: number } } } | undefined)?.loc?.start;
  if (error instanceof SyntaxError || loc) {
    const reason = String((error as Error).message).split('\n')[0].replace(/\s*\(\d+:\d+\)$/, '');
    throw new ParseError(reason, loc?.line, loc?.column);
  }
  throw error;
}

export async function formatCode(text: string, language: CodeLanguage, options: CodeFormatOptions): Promise<string> {
  const config = { ...options, parser: LANGUAGES[language].parser, plugins: PLUGINS, endOfLine: 'lf' as const };
  if (language !== 'ejs') return prettier.format(text, config).catch(rethrow);
  ejsTags(text); // reports an unclosed tag at its real location
  const elements = setAsideEjsElements(text);
  const guarded = protectEjs(elements.html);
  const formatted = await prettier.format(guarded.html, config).catch(rethrow);
  assertSameEndTags(guarded.html, formatted);
  return elements.restore(guarded.restore(formatted));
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

async function minifyMarkup(text: string, ejs: boolean, comments: CommentMode): Promise<string> {
  const options: HtmlOptions = {
    collapseWhitespace: true,
    conservativeCollapse: true, // keeps one space where there was whitespace, so inline layout never changes
    removeComments: comments !== 'preserveAll',
    ignoreCustomComments: comments === 'preserveImportant' ? [/^!/, /@license|@preserve/i] : [],
    minifyCSS: true,
    minifyJS: { format: { comments: comments === 'preserveAll' ? 'all' : comments === 'removeAll' ? false : LICENSE } },
    caseSensitive: true,
    keepClosingSlash: true,
  };
  if (!ejs) return minifyHtml(text, options);
  const tags = ejsTags(text).map((t) => t.text);
  const elements = setAsideEjsElements(text);
  const minified = elements.restore(await minifyHtml(elements.html, { ...options, ignoreCustomFragments: [/<%(?!%)[\s\S]*?%>/] }));
  const after = ejsTags(minified).map((t) => t.text);
  if (after.length !== tags.length || after.some((t, i) => t !== tags[i])) {
    throw new Error('Minifying would change an EJS tag.');
  }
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
