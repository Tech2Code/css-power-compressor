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
import { transform } from '../engine';
import { ParseError } from '../errors';
import { builtInLayout } from '../formatter/layouts';
import { balanceLines } from '../formatter/scan';
import type { CommentMode } from '../types';
import { applyEjsWhitespaceControl, assertSameEjsTags, assertSameEndTags, ejsTags, setAsideEjsElements } from './ejs';
import { LANGUAGES, type CodeFormatOptions, type CodeLanguage } from './meta';
import { joinTextLines, preClasses, protectedSpans, setAsideStrayEndTags, setAsideTextLessThan, setAsideWhitespaceElements, tagSignature } from './text';
import { hasTrailingComma, jsonTokens, restoreCssTokens, restoreJsonNumbers, SafetyError, scriptKind, verifyFormat, verifyMinify, withoutTrailingCommas, assertSameJsonTokens } from './verify';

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
  const layout = (source: string): string => {
    const broken = setAsideBrokenScripts(source);
    const html = broken.html;
    const kept = setAsideWhitespaceElements(html, ejs, classes);
    const lt = setAsideTextLessThan(joinTextLines(kept.html, ejs), ejs);
    // Joining on: elements that CSS makes whitespace-sensitive lose their line breaks too, spaces kept, as <pre> does.
    return broken.restore(kept.restore(lt.restore(beautifyHtml(lt.html, config)), options.joinPreformattedLines ? joinLineBreaks : undefined));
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
 * A JavaScript <script> whose code does not parse (template syntax such as `{{ x }}`, say) is kept
 * exactly as written, so the rest of the page can still be formatted: js-beautify would re-indent it,
 * and its meaning could not be verified.
 */
function setAsideBrokenScripts(source: string): { html: string; restore(output: string): string } {
  const kept: string[] = [];
  let mark = 'cpcrawscript';
  while (source.includes(mark)) mark += 'x';
  const html = source.replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script\s*>)/gi, (element, open: string, body: string, close: string) => {
    if (body.trim() === '') return element;
    // Template and unknown-type bodies stay exactly as written (JSON is formatted and verified by its tokens).
    if (scriptKind(open) === 'other') return `${open}/*${mark}${kept.push(body) - 1}*/${close}`;
    if (scriptKind(open) === 'json') return element;
    try {
      babel.parsers.babel.parse(body, {} as Parameters<typeof babel.parsers.babel.parse>[1]);
      return element;
    } catch {
      return `${open}/*${mark}${kept.push(body) - 1}*/${close}`;
    }
  });
  const pattern = new RegExp(`\\s*/\\*${mark}(\\d+)\\*/\\s*`, 'g');
  return {
    html,
    restore(output: string): string {
      let count = 0;
      const restored = output.replace(pattern, (_m, i: string) => (count++, kept[Number(i)]));
      if (count !== kept.length) throw new SafetyError('a <script> that is kept as written would move or disappear, so nothing was changed.');
      return restored;
    },
  };
}

/**
 * Joins the lines inside <pre> and <textarea> into one, as the user can ask for. This changes what
 * the page shows. The newline right after the start tag is dropped (browsers ignore it), and EJS
 * tags inside are kept as written.
 */
function joinPreformatted(html: string): string {
  return html.replace(/(<(pre|textarea)\b[^>]*>)([\s\S]*?)(<\/\2\s*>)/gi, (_m, open: string, _tag: string, body: string, close: string) => open + joinLineBreaks(body.replace(/^\r?\n/, '')) + close);
}

/** Every line break in text, with the spaces around it, becomes one space; tags and EJS tags are kept as written. */
function joinLineBreaks(html: string): string {
  return html
    .split(/(<%(?!%)[\s\S]*?%>|<[^>]*>)/)
    .map((part, i) => (i % 2 === 1 ? part : part.replace(/[ \t]*\r?\n[ \t]*/g, ' ')))
    .join('');
}

/** Prettier can move a comment on one pass and re-wrap on the next; format again until the output stops changing. */
async function prettierFixedPoint(text: string, options: Parameters<typeof prettier.format>[1]): Promise<string> {
  let previous = await prettier.format(text, options);
  // Unchanged by one pass means already stable (the usual format-on-save case): no second pass needed.
  if (previous === text.replace(/\r\n?/g, '\n')) return previous;
  for (let pass = 2; pass <= 3; pass++) {
    const next = await prettier.format(previous, options);
    if (next === previous) return next;
    if (pass === 3) throw new Error('Safety check failed: the formatter does not produce stable output for this file, so nothing was changed.');
    previous = next;
  }
  return previous;
}

export async function formatCode(source: string, language: CodeLanguage, options: CodeFormatOptions): Promise<string> {
  // Work in LF, as Prettier does: js-beautify takes its EOL from the first line break it sees (one in
  // a <pre> of minified CRLF markup), so CRLF input gave CRLF output once and LF the next time.
  const text = source.replace(/\r\n?/g, '\n');
  const { parser } = LANGUAGES[language];
  let result = parser === null ? formatMarkup(text, language === 'ejs', options) : await prettierFixedPoint(text, { ...prettierOnly(options, parser, text), parser, plugins: PLUGINS, endOfLine: 'lf' }).catch(rethrow);
  if (language === 'scss' || language === 'less') result = restoreCssTokens(text.replace(/\r\n?/g, '\n'), result, language); // Prettier prints LF
  if (language === 'json' || language === 'jsonc') result = restoreJsonNumbers(text.replace(/\r\n?/g, '\n'), result);
  await verifyFormat(text.replace(/\r\n?/g, '\n'), result.replace(/\r\n?/g, '\n'), language, options.joinPreformattedLines);
  return result;
}

/**
 * Options without the HTML/EJS-only ones, which Prettier would warn about. JSON with Comments gets
 * trailing commas only when the file already has one: VS Code gives that language to tsconfig.json,
 * .eslintrc.json and settings.json, and many tools read those with JSON.parse after stripping comments.
 */
function prettierOnly(options: CodeFormatOptions, parser: string, text: string): Omit<CodeFormatOptions, 'joinPreformattedLines'> & { embeddedLanguageFormatting: 'off' } {
  const { joinPreformattedLines: _markupOnly, ...rest } = options; // eslint-disable-line @typescript-eslint/no-unused-vars -- dropped on purpose
  // Code inside Markdown fences and template literals is kept as written: the check could not tell a re-formatted sample from a damaged one.
  const base = { ...rest, embeddedLanguageFormatting: 'off' as const };
  return parser === 'jsonc' ? { ...base, trailingComma: hasTrailingComma(text) ? 'all' : 'none' } : base;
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
 * Format Selection for JSON and JSON with Comments, as VS Code's own JSON formatter does it: the whole
 * file is formatted, its tokens are lined up with the original's, and only the whitespace between
 * tokens inside the selection is taken over. Any selection works, even a few members of an object.
 * shortcut: formats the whole file inline (~1 ms per KB); move to the worker if huge JSON files make Format Selection slow.
 */
async function formatJsonRange(text: string, parser: string, options: CodeFormatOptions, start: number, end: number): Promise<string | undefined> {
  const formatted = restoreJsonNumbers(text, await prettierFixedPoint(text, { ...prettierOnly(options, parser, text), parser, plugins: PLUGINS, endOfLine: 'lf' }).catch(rethrow));
  assertSameJsonTokens(text, formatted);
  const a = withoutTrailingCommas(jsonTokens(text));
  const b = withoutTrailingCommas(jsonTokens(formatted));
  const first = a.findIndex((t) => t.start >= start && t.end <= end);
  if (first === -1) return undefined;
  let last = first;
  while (last + 1 < a.length && a[last + 1].end <= end) last++;
  const prevA = first > 0 ? a[first - 1].end : 0;
  const prevB = first > 0 ? b[first - 1].end : 0;
  const gap = formatted.slice(prevB, b[first].start);
  let from = a[first].start;
  let out = '';
  if (prevA >= start) {
    from = prevA;
    out = gap;
  } else if (gap.includes('\n')) {
    from = start; // the selection starts at the beginning of the line: its indentation is re-done
    out = gap.slice(gap.lastIndexOf('\n') + 1);
  }
  out += formatted.slice(b[first].start, b[last].end);
  let to = a[last].end;
  const nextA = last + 1 < a.length ? a[last + 1].start : text.length;
  if (nextA <= end) {
    to = nextA;
    out += formatted.slice(b[last].end, last + 1 < b.length ? b[last + 1].start : formatted.length);
  }
  return text.slice(start, from) + out + text.slice(to, end);
}

/**
 * Formats only lines `first`–`last` (0-based) of `text` (LF line endings): Format Selection.
 * JavaScript and TypeScript use Prettier's own range formatting (it extends the range to whole
 * statements), JSON lines up the formatted file with the original (formatJsonRange). The others are
 * formatted as a fragment: the lines lose their common indentation, are formatted, and get it back.
 * Like VS Code's formatters, the range is first widened: SCSS and Less to balanced blocks, HTML and
 * EJS past any tag, comment, EJS tag or whitespace-sensitive element that it cuts (lines inside those
 * are never re-indented). Parse errors carry document lines.
 */
export async function formatLines(text: string, language: CodeLanguage, options: CodeFormatOptions, first: number, last: number): Promise<LineEdit | undefined> {
  const edit = await formatLinesUnchecked(text, language, options, first, last);
  if (edit) {
    const lines = text.split('\n');
    const rebuilt = [...lines.slice(0, edit.from), edit.text, ...lines.slice(edit.to + 1)].join('\n');
    await verifyFormat(text.replace(/\r\n?/g, '\n'), rebuilt.replace(/\r\n?/g, '\n'), language, options.joinPreformattedLines);
  }
  return edit;
}

async function formatLinesUnchecked(text: string, language: CodeLanguage, options: CodeFormatOptions, first: number, last: number): Promise<LineEdit | undefined> {
  // In YAML and Markdown a line means what its surroundings make it (indentation, block scalars,
  // lists, code fences); a sweep over every selection broke both when formatted alone.
  if (language === 'yaml' || language === 'markdown') {
    throw new Error(`Format Selection is not available for ${LANGUAGES[language].label}: a few lines formatted on their own can change what the file means. Use Format Document.`);
  }
  const lines = text.split('\n');
  const { parser } = LANGUAGES[language];
  const starts = [0];
  for (const l of lines) starts.push(starts[starts.length - 1] + l.length + 1);
  const lineEnd = (n: number): number => starts[n] + lines[n].length;
  if (parser === 'babel' || parser === 'typescript') {
    const format = (rangeStart: number, rangeEnd: number): Promise<string> => prettier.format(text, { ...prettierOnly(options, parser, text), parser, plugins: PLUGINS, endOfLine: 'lf', rangeStart, rangeEnd });
    let out: string;
    try {
      out = await format(starts[first], lineEnd(last));
    } catch (error) {
      // Prettier's range formatting can fail on valid code (a selected parameter of an interface call
      // signature re-parses as an arrow function). When the file parses, retry with the top-level
      // statements around the selection; a real syntax error fails the parse and is reported.
      const parse = (parser === 'babel' ? babel.parsers.babel : typescript.parsers.typescript).parse;
      let body: AstNode[];
      try {
        body = ((await parse(text, {} as Parameters<typeof parse>[1])) as unknown as { body: AstNode[] }).body;
      } catch {
        return rethrow(error);
      }
      // Babel nodes carry start/end, typescript-estree nodes range: [start, end].
      const span = (st: AstNode): [number, number] => (Array.isArray(st.range) ? (st.range as [number, number]) : [st.start ?? 0, st.end ?? 0]);
      const around = body.map(span).filter(([s, e]) => s < lineEnd(last) && e > starts[first]);
      if (around.length === 0) return rethrow(error);
      out = await format(Math.min(starts[first], around[0][0]), Math.max(lineEnd(last), around[around.length - 1][1])).catch(rethrow);
    }
    return changedLines(lines, out.split('\n'));
  }
  if (parser === 'json' || parser === 'jsonc') {
    const out = await formatJsonRange(text, parser, options, starts[first], lineEnd(last));
    return out === undefined || out === text.slice(starts[first], lineEnd(last)) ? undefined : { from: first, to: last, text: out };
  }
  const ejs = language === 'ejs';
  const classes = parser === null ? [...preClasses(text)] : [];
  if (parser === null) {
    const spans = protectedSpans(text, ejs, classes);
    const lineOf = (offset: number): number => text.slice(0, offset).split('\n').length - 1;
    for (let moved = true; moved; ) {
      moved = false;
      for (const [s, e] of spans) {
        if (starts[first] > s && starts[first] < e) [first, moved] = [lineOf(s), true];
        if (lineEnd(last) > s && lineEnd(last) < e) [last, moved] = [lineOf(e), true];
      }
    }
  } else {
    [first, last] = balanceLines(text, first, last, true);
  }
  const selected = lines.slice(first, last + 1);
  const fragment = selected.join('\n');
  const indent = /^[ \t]*/.exec(selected.find((l) => l.trim()) ?? '')?.[0] ?? '';
  const markupSpans = (html: string): [number, number][] => (parser === null ? protectedSpans(html, ejs, classes) : []);
  const body = mapLines(fragment, markupSpans(fragment), (l) => (l.startsWith(indent) ? l.slice(indent.length) : l));
  // A fragment that does not parse alone gets a hint; its lines become document lines.
  const hint = (error: unknown): never => {
    if (error instanceof ParseError) throw new ParseError(`${error.reason}. Select complete code, or use Format Document`, error.line === undefined ? undefined : error.line + first, error.column === undefined ? undefined : error.column + indent.length);
    throw error;
  };
  let formatted: string;
  try {
    formatted = parser === null ? formatMarkup(body, ejs, options, classes) : await prettierFixedPoint(body, { ...prettierOnly(options, parser, text), parser, plugins: PLUGINS, endOfLine: 'lf' }).catch(rethrow);
  } catch (error) {
    return hint(error);
  }
  if (language === 'scss' || language === 'less') formatted = restoreCssTokens(body.replace(/\r\n?/g, '\n'), formatted, language);
  formatted = formatted.replace(/\n$/, '');
  const out = mapLines(formatted, markupSpans(formatted), (l) => (l ? indent + l : l));
  return out === fragment ? undefined : { from: first, to: last, text: out };
}

const LICENSE = /^!|@license|@preserve/i;

/**
 * Script mode (no `module: true`): top-level names stay, so globals used by other scripts keep working.
 * Function and class names stay too: code reads them (`fn.name`, `constructor.name`, error messages).
 */
const jsMinifyOptions = (comments: CommentMode): MinifyOptions => ({
  keep_fnames: true,
  keep_classnames: true,
  format: { comments: comments === 'preserveAll' ? 'all' : comments === 'removeAll' ? false : LICENSE },
});

/**
 * JSON without the whitespace between tokens; strings are copied as written (escapes, big numbers).
 * `part`: a selection, which may also be members of an object or items of an array (`"a": 1, "b": 2`).
 */
function minifyJson(text: string, part = false): string {
  try {
    JSON.parse(text);
  } catch (error) {
    const list = text.trim().replace(/,$/, '');
    const isList = part && [`{${list}}`, `[${list}]`].some((wrapped) => {
      try {
        JSON.parse(wrapped);
        return true;
      } catch {
        return false;
      }
    });
    if (!isList) {
      const match = /position (\d+)/.exec(String(error));
      const reason = (error as Error).message.replace(/ (?:in|after) JSON at position.*$/, '');
      if (!match) throw new ParseError(reason);
      const before = text.slice(0, Number(match[1]));
      throw new ParseError(reason, before.split('\n').length, before.length - before.lastIndexOf('\n'));
    }
  }
  return text.replace(/("(?:[^"\\]|\\.)*")|\s+/g, (_m, str: string | undefined) => str ?? '');
}

/** A JSON selection must not start or end inside a string: its whitespace is text there. */
export function assertJsonSelection(text: string, start: number, end: number): void {
  for (const m of text.matchAll(/"(?:[^"\\\n]|\\.)*"/g)) {
    const [s, e] = [m.index, m.index + m[0].length];
    if ((start > s && start < e) || (end > s && end < e)) throw new Error('The selection starts or ends inside a string. Select whole values or members.');
  }
}

async function minifyJavaScript(text: string, comments: CommentMode): Promise<string> {
  try {
    return (await minifyJs(text, jsMinifyOptions(comments))).code ?? '';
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
    // The minifier swaps ignored fragments for tab-delimited ids, and the set-asides leave `cpc…`
    // placeholders; cut at either so they never show.
    const snippet = rest.split('\t')[0].split(/cpc(?:lt|end|keep|ws)/)[0].split('\n')[0].slice(0, 40).trim();
    // `rest` runs to the end of the input: when nothing was set aside before it, that places it exactly.
    const at = source.endsWith(rest) ? source.length - rest.length + (rest.length - rest.trimStart().length) : snippet ? source.indexOf(snippet) : -1;
    const reason = `The HTML minifier could not parse the markup that starts with "${snippet}"`;
    if (at === -1) throw new ParseError(reason);
    const before = source.slice(0, at);
    throw new ParseError(reason, before.split('\n').length, at - before.lastIndexOf('\n'));
  }
}

/**
 * CSS in <style> and style="" goes through the extension's own engine at the maximum safe level
 * (Production). html-minifier's own CSS minifier (clean-css) drops nested rules and @layer blocks.
 * CSS it cannot parse (a template placeholder, say) is kept as written.
 */
function cssMinifier(comments: CommentMode): (text: string, type?: string) => Promise<string> {
  return async (text, type) => {
    if (type === 'media') return text;
    try {
      const css = type === 'inline' ? `x{${text}}` : text;
      const { output } = await transform(css, { layout: builtInLayout('minify'), level: 'advanced', comments, browserslist: 'defaults' });
      return type === 'inline' ? output.replace(/^x\{([\s\S]*)\}$/, '$1') : output;
    } catch {
      return text;
    }
  };
}

async function minifyMarkup(text: string, ejs: boolean, comments: CommentMode, classes: readonly string[]): Promise<string> {
  const options: HtmlOptions = {
    collapseWhitespace: true,
    conservativeCollapse: true, // keeps one space where there was whitespace, so inline layout never changes
    collapseBooleanAttributes: true, // `selected`, not `selected="selected"`
    removeComments: comments !== 'preserveAll',
    ignoreCustomComments: comments === 'preserveImportant' ? [/^!/, /@license|@preserve/i] : [],
    minifyCSS: cssMinifier(comments),
    minifyJS: jsMinifyOptions(comments),
    caseSensitive: true,
    keepClosingSlash: true,
    // Never complete markup (`<p>a` → `<p>a</p>`): a template opens elements in one EJS branch and closes them in another.
    includeAutoGeneratedTags: false,
  };
  // Elements that CSS makes whitespace-sensitive are kept as written: the minifier cannot see CSS.
  if (!ejs) {
    const kept = setAsideWhitespaceElements(text, false, classes);
    const lt = setAsideTextLessThan(kept.html, false);
    const stray = setAsideStrayEndTags(lt.html, false);
    const minified = kept.restore(lt.restore(stray.restore(await runHtmlMinifier(stray.html, options, text))));
    if (tagSignature(minified, false) !== tagSignature(text, false)) throw new Error('Minifying would add or drop a tag.');
    return minified;
  }
  const tags = ejsTags(text);
  const elements = setAsideEjsElements(applyEjsWhitespaceControl(text));
  const kept = setAsideWhitespaceElements(elements.html, true, classes);
  const lt = setAsideTextLessThan(kept.html, true);
  const stray = setAsideStrayEndTags(lt.html, true);
  // A `_%>` keeps the line break and indentation after it (see applyEjsWhitespaceControl): collapsed
  // to a space, `_%>` would slurp it. A text token in its place leaves the minifier nothing to collapse.
  const afterSlurp: string[] = [];
  let token = 'cpcws';
  while (text.includes(token)) token += 'x';
  const guarded = stray.html.replace(/_%>((?:\r\n|\r|\n)[ \t]+)/g, (_m, ws: string) => `_%>${token}${afterSlurp.push(ws) - 1}x`);
  // `<%%` is EJS's literal `<%`: kept as a fragment, or the HTML parser stops at it.
  const out = await runHtmlMinifier(guarded, { ...options, ignoreCustomFragments: [/<%(?!%)[\s\S]*?%>/, /<%%/] }, text);
  const minified = elements.restore(kept.restore(lt.restore(stray.restore(out.replace(new RegExp(`${token}(\\d+)x`, 'g'), (_m, i: string) => afterSlurp[Number(i)])))));
  assertSameEjsTags(tags, minified);
  // In a template, elements may open in one branch and close in another; a completed tag changes the output.
  if (tagSignature(minified, true) !== tagSignature(text, true)) throw new Error('Minifying would add or drop a tag in this template (a stray end tag, say).');
  return minified;
}

/** `classes`: whitespace-sensitive classes from the rest of the document, when `text` is a selection without its <style>. */
interface AstNode {
  type?: unknown;
  start?: number;
  end?: number;
  [key: string]: unknown;
}

/** Parses `code` and returns [start, end) without whitespace and whole comments at both ends, and every statement list. */
async function statementContext(code: string, start: number, end: number): Promise<{ s: number; e: number; lists: AstNode[][] }> {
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
  return { s, e, lists };
}

const WHOLE_STATEMENTS = 'Select whole statements: the selection starts or ends inside a statement or expression, and minifying or formatting that part alone could change the code.';

/**
 * JavaScript that is minified on its own must be whole statements of `code`, all in one statement
 * list. Otherwise the result can change the program: `1 + 2` picked out of `a * 1 + 2` minifies to
 * nothing (an expression without effects), and a line cut out of a longer expression gains a `;`.
 * Whitespace and comments around the selection are ignored. Throws when the check fails.
 */
export async function assertWholeStatements(code: string, start: number, end: number): Promise<void> {
  const { s, e, lists } = await statementContext(code, start, end);
  const aligned = lists.some((list) => {
    const first = list.findIndex((st) => st.start === s);
    return first !== -1 && list.slice(first).some((st) => st.end === e);
  });
  if (!aligned) throw new Error(WHOLE_STATEMENTS);
}

/**
 * The smallest run of whole statements, in one statement list, that covers [start, end): what Format
 * Selection formats, as Prettier widens a range in a JavaScript file.
 */
export async function widenToStatements(code: string, start: number, end: number): Promise<[number, number]> {
  const { s, e, lists } = await statementContext(code, start, end);
  let best: [number, number] | undefined;
  for (const list of lists) {
    const over = list.filter((st) => (st.start ?? 0) < e && (st.end ?? 0) > s);
    if (over.length === 0) continue;
    const span: [number, number] = [over[0].start ?? 0, over[over.length - 1].end ?? 0];
    if (span[0] <= s && span[1] >= e && (!best || span[1] - span[0] < best[1] - best[0])) best = span;
  }
  if (!best) throw new Error(WHOLE_STATEMENTS);
  return best;
}

/** `part`: `text` is a selection (JSON may then be members or items). */
export async function minifyCode(text: string, language: CodeLanguage, comments: CommentMode, classes: readonly string[] = [], part = false): Promise<string> {
  const result = await minifyUnchecked(text, language, comments, classes, part);
  await verifyMinify(text.replace(/\r\n?/g, '\n'), result.replace(/\r\n?/g, '\n'), language);
  return result;
}

async function minifyUnchecked(text: string, language: CodeLanguage, comments: CommentMode, classes: readonly string[], part: boolean): Promise<string> {
  switch (language) {
    case 'javascript':
      return minifyJavaScript(text, comments);
    case 'json':
      return minifyJson(text, part);
    case 'html':
    case 'ejs':
      return minifyMarkup(text, language === 'ejs', comments, classes);
    default:
      throw new Error(`Minify is not available for ${LANGUAGES[language].label}. It can be formatted.`);
  }
}
