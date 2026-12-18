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
import { applyEjsWhitespaceControl, assertSameEjsTags, assertSameEndTags, ejsTags, setAsideEjsElements } from './ejs';
import { LANGUAGES, type CodeFormatOptions, type CodeLanguage } from './meta';
import { joinTextLines, preClasses, protectedSpans, setAsideWhitespaceElements, tagSignature } from './text';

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
function formatMarkup(text: string, ejs: boolean, options: CodeFormatOptions, classes: readonly string[] = []): string {
  const indent = { indent_size: options.tabWidth, indent_with_tabs: options.useTabs, end_with_newline: false };
  const code = { ...indent, preserve_newlines: true, max_preserve_newlines: 1 };
  // The typings lack the nested js/css options, which stop a blank line before </script> and </style>.
  const config: HTMLBeautifyOptions & { js: JSBeautifyOptions; css: CSSBeautifyOptions } = {
    ...indent,
    end_with_newline: true,
    wrap_line_length: 0,
    // Line breaks in text are joined by joinTextLines first; the ones it keeps (next to EJS control
    // tags) must survive, or js-beautify would pull control tags onto one line with the HTML.
    preserve_newlines: true,
    max_preserve_newlines: 1,
    indent_inner_html: true,
    extra_liners: [],
    templating: [ejs ? 'erb' : 'none'],
    js: code,
    css: code,
  };
  const join = (html: string): string => (options.joinPreformattedLines ? joinPreformatted(html) : html);
  const layout = (html: string): string => {
    const kept = setAsideWhitespaceElements(html, ejs, classes);
    return kept.restore(beautifyHtml(joinTextLines(kept.html, ejs), config));
  };
  if (!ejs) return join(layout(text));
  const tags = ejsTags(text); // also reports an unclosed tag at its real location
  const elements = setAsideEjsElements(applyEjsWhitespaceControl(text));
  const formatted = join(elements.restore(layout(elements.html)));
  assertSameEjsTags(tags, formatted);
  assertSameEndTags(text, formatted);
  return formatted;
}

/**
 * Joins the lines inside <pre> and <textarea> into one, as the user can ask for. This changes what
 * the page shows. The newline right after the start tag is dropped (browsers ignore it), and EJS
 * tags inside are kept as written.
 */
function joinPreformatted(html: string): string {
  return html.replace(/(<(pre|textarea)\b[^>]*>)([\s\S]*?)(<\/\2\s*>)/gi, (_m, open: string, _tag: string, body: string, close: string) => {
    const parts = body.replace(/^\r?\n/, '').split(/(<%(?!%)[\s\S]*?%>)/);
    return open + parts.map((part, i) => (i % 2 === 1 ? part : part.replace(/[ \t]*\r?\n[ \t]*/g, ' '))).join('') + close;
  });
}

export async function formatCode(text: string, language: CodeLanguage, options: CodeFormatOptions): Promise<string> {
  const { parser } = LANGUAGES[language];
  if (parser === null) return formatMarkup(text, language === 'ejs', options);
  return prettier.format(text, { ...prettierOnly(options), parser, plugins: PLUGINS, endOfLine: 'lf' }).catch(rethrow);
}

/** Options without the HTML/EJS-only ones, which Prettier would warn about. */
function prettierOnly(options: CodeFormatOptions): Omit<CodeFormatOptions, 'joinPreformattedLines'> {
  const { joinPreformattedLines: _markupOnly, ...rest } = options; // eslint-disable-line @typescript-eslint/no-unused-vars -- dropped on purpose
  return rest;
}

/** A replacement for lines `from`–`to` (0-based, inclusive) of the original text. */
export interface LineEdit {
  from: number;
  to: number;
  text: string;
}

/** The smallest run of lines that differs, or undefined when nothing does. */
function changedLines(before: readonly string[], after: readonly string[]): LineEdit | undefined {
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  if (head === before.length && head === after.length) return undefined;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  // Keep at least one original line in the edit: a replacement, never a bare insertion.
  if (before.length - head - tail === 0) {
    if (tail > 0) tail--;
    else head--;
  }
  return { from: head, to: before.length - 1 - tail, text: after.slice(head, after.length - tail).join('\n') };
}

/** Applies `change` to every line except those that start inside a span (text there is content). */
function mapLines(text: string, spans: readonly [number, number][], change: (line: string) => string): string {
  let at = 0;
  return text
    .split('\n')
    .map((line) => {
      const start = at;
      at += line.length + 1;
      return spans.some(([s, e]) => start > s && start < e) ? line : change(line);
    })
    .join('\n');
}

/**
 * Formats only lines `first`–`last` (0-based) of `text` (LF line endings): Format Selection.
 * JavaScript and TypeScript use Prettier's own range formatting (it extends the range to whole
 * statements). The others are formatted as a fragment: the lines lose their common indentation,
 * are formatted, and get it back. HTML and EJS refuse a selection that cuts through a tag, a
 * comment, an EJS tag or a whitespace-sensitive element, and never re-indent lines inside them.
 */
export async function formatLines(text: string, language: CodeLanguage, options: CodeFormatOptions, first: number, last: number): Promise<LineEdit | undefined> {
  // In YAML and Markdown a line means what its surroundings make it (indentation, block scalars,
  // lists, code fences); a sweep over every selection broke both when formatted alone.
  if (language === 'yaml' || language === 'markdown') {
    throw new Error(`Format Selection is not available for ${LANGUAGES[language].label}: a few lines formatted on their own can change what the file means. Use Format Document.`);
  }
  const lines = text.split('\n');
  const { parser } = LANGUAGES[language];
  const lineStart = (n: number): number => lines.slice(0, n).reduce((sum, l) => sum + l.length + 1, 0);
  if (parser === 'babel' || parser === 'typescript') {
    const range = { rangeStart: lineStart(first), rangeEnd: lineStart(last) + lines[last].length };
    const out = await prettier.format(text, { ...prettierOnly(options), parser, plugins: PLUGINS, endOfLine: 'lf', ...range }).catch(rethrow);
    return changedLines(lines, out.split('\n'));
  }
  const selected = lines.slice(first, last + 1);
  const fragment = selected.join('\n');
  const indent = /^[ \t]*/.exec(selected.find((l) => l.trim()) ?? '')?.[0] ?? '';
  const ejs = language === 'ejs';
  const classes = parser === null ? [...preClasses(text)] : [];
  if (parser === null) {
    const spans = protectedSpans(text, ejs, classes);
    const cuts = (offset: number): boolean => spans.some(([s, e]) => offset > s && offset < e);
    if (cuts(lineStart(first)) || cuts(lineStart(last) + lines[last].length)) {
      throw new Error('The selection starts or ends inside a tag, a comment, an EJS tag, or a <pre>, <textarea>, <script> or <style> element. Select whole elements, or use Format Document.');
    }
  }
  const markupSpans = (html: string): [number, number][] => (parser === null ? protectedSpans(html, ejs, classes) : []);
  const body = mapLines(fragment, markupSpans(fragment), (l) => (l.startsWith(indent) ? l.slice(indent.length) : l));
  // A fragment that does not parse alone (half a JSON object, say) gets a hint; lines are fragment-relative.
  const hint = (error: unknown): never => {
    if (error instanceof ParseError) throw new ParseError(`${error.reason}. Select complete code, or use Format Document`, error.line, error.column);
    throw error;
  };
  const formatted = (
    parser === null ? formatMarkup(body, ejs, options, classes) : await prettier.format(body, { ...prettierOnly(options), parser, plugins: PLUGINS, endOfLine: 'lf' }).catch(rethrow).catch(hint)
  ).replace(/\n$/, '');
  const out = mapLines(formatted, markupSpans(formatted), (l) => (l ? indent + l : l));
  return out === fragment ? undefined : { from: first, to: last, text: out };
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

async function minifyMarkup(text: string, ejs: boolean, comments: CommentMode, classes: readonly string[]): Promise<string> {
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
  // Elements that CSS makes whitespace-sensitive are kept as written: the minifier cannot see CSS.
  if (!ejs) {
    const kept = setAsideWhitespaceElements(text, false, classes);
    return kept.restore(await runHtmlMinifier(kept.html, options, text));
  }
  const tags = ejsTags(text);
  const elements = setAsideEjsElements(applyEjsWhitespaceControl(text));
  const kept = setAsideWhitespaceElements(elements.html, true, classes);
  // A `_%>` keeps the line break and indentation after it (see applyEjsWhitespaceControl): collapsed
  // to a space, `_%>` would slurp it. A text token in its place leaves the minifier nothing to collapse.
  const afterSlurp: string[] = [];
  let token = 'cpcws';
  while (text.includes(token)) token += 'x';
  const guarded = kept.html.replace(/_%>((?:\r\n|\r|\n)[ \t]+)/g, (_m, ws: string) => `_%>${token}${afterSlurp.push(ws) - 1}x`);
  // `<%%` is EJS's literal `<%`: kept as a fragment, or the HTML parser stops at it.
  const out = await runHtmlMinifier(guarded, { ...options, ignoreCustomFragments: [/<%(?!%)[\s\S]*?%>/, /<%%/] }, text);
  const minified = elements.restore(kept.restore(out.replace(new RegExp(`${token}(\\d+)x`, 'g'), (_m, i: string) => afterSlurp[Number(i)])));
  assertSameEjsTags(tags, minified);
  // In a template, elements may open in one branch and close in another; a completed tag changes the output.
  if (tagSignature(minified, true) !== tagSignature(text, true)) throw new Error('Minifying would add closing tags to this template (an element is opened in one EJS branch and closed elsewhere).');
  return minified;
}

/** `classes`: whitespace-sensitive classes from the rest of the document, when `text` is a selection without its <style>. */
interface AstNode {
  type?: unknown;
  start?: number;
  end?: number;
  [key: string]: unknown;
}

/**
 * JavaScript that is minified or formatted on its own must be whole statements of `code`, all in one
 * statement list. Otherwise the result can change the program: `1 + 2` picked out of `a * 1 + 2`
 * minifies to nothing (an expression without effects), and a line cut out of a longer expression
 * gains a `;`. Whitespace and comments around the selection are ignored. Throws when the check fails.
 */
export async function assertWholeStatements(code: string, start: number, end: number): Promise<void> {
  let ast: AstNode;
  try {
    // The parser needs none of Prettier's printing options; the typings demand them all.
    ast = (await babel.parsers.babel.parse(code, {} as Parameters<typeof babel.parsers.babel.parse>[1])) as unknown as AstNode;
  } catch (error) {
    throw new Error(`The JavaScript around the selection does not parse, so the selection cannot be checked: ${String((error as Error).message).split('\n')[0]}`);
  }
  const comments = ((ast.comments as AstNode[] | undefined) ?? []).map((c) => [c.start ?? 0, c.end ?? 0] as const);
  let s = start;
  let e = end;
  // Step over whitespace and whole comments at both ends until neither moves.
  for (;;) {
    while (s < e && /\s/.test(code[s])) s++;
    const c = comments.find(([cs, ce]) => cs === s && ce <= e);
    if (!c) break;
    s = c[1];
  }
  for (;;) {
    while (e > s && /\s/.test(code[e - 1])) e--;
    const c = comments.find(([cs, ce]) => ce === e && cs >= s);
    if (!c) break;
    e = c[0];
  }
  if (s >= e) throw new Error('Only whitespace or comments are selected.');
  const lists: AstNode[][] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    const n = node as AstNode;
    if (typeof n.type === 'string' && /^(Program|BlockStatement|StaticBlock)$/.test(n.type) && Array.isArray(n.body)) lists.push(n.body as AstNode[]);
    if (n.type === 'SwitchCase' && Array.isArray(n.consequent)) lists.push(n.consequent as AstNode[]);
    for (const [key, value] of Object.entries(n)) if (key !== 'loc' && key !== 'comments' && typeof value === 'object') walk(value);
  };
  walk(ast);
  const aligned = lists.some((list) => {
    const first = list.findIndex((st) => st.start === s);
    return first !== -1 && list.slice(first).some((st) => st.end === e);
  });
  if (!aligned) {
    throw new Error('Select whole statements: the selection starts or ends inside a statement or expression, and minifying or formatting that part alone could change the code.');
  }
}

export async function minifyCode(text: string, language: CodeLanguage, comments: CommentMode, classes: readonly string[] = []): Promise<string> {
  switch (language) {
    case 'javascript':
      return minifyJavaScript(text, comments);
    case 'json':
      return minifyJson(text);
    case 'html':
    case 'ejs':
      return minifyMarkup(text, language === 'ejs', comments, classes);
    default:
      throw new Error(`Minify is not available for ${LANGUAGES[language].label}. It can be formatted.`);
  }
}
