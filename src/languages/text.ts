/**
 * Text layout for HTML and EJS formatting. Browsers show a line break in ordinary text as a space,
 * so text written over several lines can be joined onto one line without changing the page. The
 * exceptions are kept exactly as written: <pre>, <textarea>, <script>, <style>, comments, tags with
 * their attributes, EJS tags, and elements that CSS makes whitespace-sensitive (`white-space: pre`,
 * `pre-wrap`, `pre-line`, `break-spaces`), from an inline style or a `.class` rule in the file's <style>.
 */

import { JS_SCRIPT_TYPES } from './meta';

const EJS_TAG = String.raw`<%(?!%)[\s\S]*?%>`;
/** A start or end tag; quoted values and EJS tags inside it may contain `>`. */
const HTML_TAG = String.raw`<\/?[a-zA-Z][^\s/>]*(?:${EJS_TAG}|"(?:${EJS_TAG}|[^"])*"|'(?:${EJS_TAG}|[^'])*'|[^'">])*>`;
// A named group: RAW sits inside the tokenizer's alternation, where `\1` would name another group.
const RAW = String.raw`<(?<raw>pre|textarea|script|style)\b(?:${EJS_TAG}|"[^"]*"|'[^']*'|[^'">])*>[\s\S]*?<\/\k<raw>\s*>`;

type Kind = 'ejs' | 'comment' | 'raw' | 'tag' | 'text';
interface Token { kind: Kind; text: string }

function tokenize(source: string, ejs: boolean): Token[] {
  const pattern = new RegExp(`(${ejs ? EJS_TAG : '(?!)'})|(<!--[\\s\\S]*?-->)|(${RAW})|(${HTML_TAG})`, 'gi');
  const tokens: Token[] = [];
  let at = 0;
  for (const m of source.matchAll(pattern)) {
    if (m.index > at) tokens.push({ kind: 'text', text: source.slice(at, m.index) });
    tokens.push({ kind: m[1] ? 'ejs' : m[2] ? 'comment' : m[3] ? 'raw' : 'tag', text: m[0] });
    at = m.index + m[0].length;
  }
  if (at < source.length) tokens.push({ kind: 'text', text: source.slice(at) });
  return tokens;
}

const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;
const WS_VALUE = /white-space\s*:\s*(pre|pre-wrap|pre-line|break-spaces)\b/i;
const tagName = (tag: string): string => /^<\/?([^\s/>]+)/.exec(tag)?.[1].toLowerCase() ?? '';

/** Class names that simple `.name { … white-space: pre… }` rules in the file's <style> elements make whitespace-sensitive. */
export function preClasses(source: string): Set<string> {
  const names = new Set<string>();
  for (const style of source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)) {
    for (const rule of style[1].matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!WS_VALUE.test(rule[2])) continue;
      for (const selector of rule[1].split(',')) {
        const cls = /\.([\w-]+)\s*$/.exec(selector.trim());
        if (cls) names.add(cls[1]);
      }
    }
  }
  return names;
}

function isWhitespaceSensitive(tag: string, classes: Set<string>): boolean {
  if (tag.startsWith('</') || /\/>$/.test(tag) || VOID.test(tagName(tag))) return false;
  const style = /\sstyle\s*=\s*("([^"]*)"|'([^']*)')/i.exec(tag);
  if (style && WS_VALUE.test(style[2] ?? style[3] ?? '')) return true;
  const cls = /\sclass\s*=\s*("([^"]*)"|'([^']*)')/i.exec(tag);
  return !!cls && (cls[2] ?? cls[3] ?? '').split(/\s+/).some((c) => classes.has(c));
}

/** Index of the end tag that closes the start tag at `i` (same-name elements nested inside counted), or -1. */
function matchingEnd(tokens: readonly Token[], i: number): number {
  const name = tagName(tokens[i].text);
  let depth = 0;
  for (let j = i; j < tokens.length; j++) {
    if (tokens[j].kind !== 'tag' || tagName(tokens[j].text) !== name) continue;
    depth += tokens[j].text.startsWith('</') ? -1 : 1;
    if (depth === 0) return j;
  }
  return -1;
}

/**
 * [start, end) offsets that formatting must neither cut through nor re-indent: tags with their
 * attributes, EJS tags, comments, <pre>/<textarea>/<script>/<style>, and whitespace-sensitive elements.
 * `extraClasses`: whitespace-sensitive classes from the rest of the document (a selection has no <style>).
 */
export function protectedSpans(source: string, ejs: boolean, extraClasses: readonly string[] = []): [number, number][] {
  const classes = new Set([...preClasses(source), ...extraClasses]);
  const tokens = tokenize(source, ejs);
  const spans: [number, number][] = [];
  let at = 0;
  for (let i = 0; i < tokens.length; i++) {
    const start = at;
    at += tokens[i].text.length;
    if (tokens[i].kind === 'text') continue;
    const end = tokens[i].kind === 'tag' && isWhitespaceSensitive(tokens[i].text, classes) ? matchingEnd(tokens, i) : -1;
    for (let j = i + 1; j <= end; j++) at += tokens[j].text.length;
    if (end !== -1) i = end;
    spans.push([start, at]);
  }
  return spans;
}

/**
 * Adds `indent` to every non-empty line of `html`, except lines that start inside a tag, a comment,
 * an EJS tag, <pre>, <textarea>, <script>, <style> or a whitespace-sensitive element: their text is content.
 */
export function indentOutside(html: string, indent: string, ejs: boolean, extraClasses: readonly string[] = []): string {
  const spans = protectedSpans(html, ejs, extraClasses);
  let at = 0;
  return html
    .split('\n')
    .map((line) => {
      const start = at;
      at += line.length + 1;
      return line && !spans.some(([s, e]) => start > s && start < e) ? indent + line : line;
    })
    .join('\n');
}

export interface SetAside {
  html: string;
  /** `change`, when given, is applied to each element put back. */
  restore(output: string, change?: (element: string) => string): string;
}

/**
 * Swaps every element that CSS makes whitespace-sensitive for an empty element of the same name
 * (`<div cpckeep0></div>`), so the formatter lays it out like the real one (block or inline) but
 * can neither join nor re-indent its text. restore() puts each back exactly as written and refuses
 * if one went missing or moved.
 */
export function setAsideWhitespaceElements(source: string, ejs: boolean, extraClasses: readonly string[] = []): SetAside {
  const classes = new Set([...preClasses(source), ...extraClasses]);
  const tokens = tokenize(source, ejs);
  const kept: string[] = [];
  let prefix = 'cpckeep';
  while (source.includes(prefix)) prefix += 'x';
  let html = '';
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.kind !== 'tag' || !isWhitespaceSensitive(token.text, classes)) {
      html += token.text;
      continue;
    }
    const name = tagName(token.text);
    const end = matchingEnd(tokens, i);
    if (end === -1) {
      html += token.text; // never closed: leave it to the formatter
      continue;
    }
    kept.push(tokens.slice(i, end + 1).map((t) => t.text).join(''));
    html += `<${name} ${prefix}${kept.length - 1}></${name}>`;
    i = end;
  }
  const pattern = new RegExp(`<([^\\s/>]+) ${prefix}(\\d+)><\\/\\1>`, 'gi');
  return {
    html,
    restore(output: string, change = (element: string): string => element): string {
      const found = [...output.matchAll(pattern)].map((m) => Number(m[2]));
      if (found.length !== kept.length || found.some((n, i) => n !== i)) throw new Error('Formatting would move or drop an element whose CSS keeps its line breaks (white-space: pre…).');
      return output.replace(pattern, (_m, _name: string, n: string) => change(kept[Number(n)]));
    },
  };
}

/**
 * Swaps every `<` that browsers read as text (not followed by a letter, `/`, `!` or `?`: `a < b`,
 * `a<-b`, EJS's `<%%`) for a placeholder. js-beautify takes such a `<` for a tag (`c > d` → `c> d`,
 * `a<-b</p>` → `a<-b< /p>`) and html-minifier cannot parse it at all.
 */
export function setAsideTextLessThan(source: string, ejs: boolean): SetAside {
  let mark = 'cpclt';
  while (source.includes(mark)) mark += 'x';
  let count = 0;
  const html = tokenize(source, ejs)
    .map((t) => (t.kind === 'text' ? t.text.replace(/<(?![a-zA-Z/!?])/g, () => (count++, mark)) : t.text))
    .join('');
  return {
    html,
    restore(output: string): string {
      if (output.split(mark).length - 1 !== count) throw new Error('Processing would move or drop a "<" written in text.');
      return output.split(mark).join('<');
    },
  };
}

/**
 * Swaps every end tag with no start tag before it (a footer partial's `</div>`, the end of a selection)
 * for a text placeholder: html-minifier deletes such end tags, which breaks the page that includes the file.
 */
export function setAsideStrayEndTags(source: string, ejs: boolean): SetAside {
  let mark = 'cpcend';
  while (source.includes(mark)) mark += 'x';
  const kept: string[] = [];
  const open: string[] = [];
  const html = tokenize(source, ejs)
    .map((t) => {
      if (t.kind !== 'tag' || /\/>$/.test(t.text) || VOID.test(tagName(t.text))) return t.text;
      const name = tagName(t.text);
      if (!t.text.startsWith('</')) open.push(name);
      else if (open.includes(name)) open.length = open.lastIndexOf(name);
      else return `${mark}${kept.push(t.text) - 1}x`;
      return t.text;
    })
    .join('');
  const pattern = new RegExp(`${mark}(\\d+)x`, 'g');
  return {
    html,
    restore(output: string): string {
      const found = [...output.matchAll(pattern)].map((m) => Number(m[1]));
      if (found.length !== kept.length || found.some((n, i) => n !== i)) throw new Error('Processing would move or drop an end tag whose start tag is in another file.');
      return output.replace(pattern, (_m, n: string) => kept[Number(n)]);
    },
  };
}

/** EJS control tags (`<% if … %>`, `<%# %>`, `<%_ %>`) keep their own lines; output tags (`<%=`, `<%-`) are text. */
const isControl = (token: Token | undefined): boolean => token?.kind === 'ejs' && !/^<%[=-]/.test(token.text);
/** `-%>` and `_%>` make EJS drop the newline after them; a space there would be output instead. */
const slurpsNewline = (token: Token | undefined): boolean => token?.kind === 'ejs' && /[-_]%>$/.test(token.text);

/**
 * Joins text written over several lines into one line: every whitespace run that holds a line break
 * becomes one space. Runs next to an EJS control tag, or at the start or end of the file, are kept,
 * so the formatter can still put control tags and blocks on their own lines. Whitespace alone between
 * two tags becomes one line break: elements stay on their own lines, blank lines go.
 */
export function joinTextLines(source: string, ejs: boolean): string {
  const tokens = tokenize(source, ejs);
  return tokens
    .map((token, i) => {
      if (token.kind !== 'text') return token.text;
      const prev = tokens[i - 1];
      const next = tokens[i + 1];
      // Only whitespace between two tags: one line break, so each element keeps its own line (no blank lines).
      if (/^\s*\n\s*$/.test(token.text)) return prev && next && !slurpsNewline(prev) ? '\n' : token.text;
      return token.text.replace(/\s*\n\s*/g, (run, offset: number) => {
        const atStart = offset === 0;
        const atEnd = offset + run.length === token.text.length;
        if (atStart && (!prev || isControl(prev) || slurpsNewline(prev))) return run;
        if (atEnd && (!next || isControl(next))) return run;
        return ' ';
      });
    })
    .join('');
}

interface Embedded {
  kind: 'css' | 'js';
  /** Offsets of the element's content, between its start and end tags. */
  from: number;
  to: number;
  /** The raw element token, tags included. */
  start: number;
  end: number;
}

/** Every <style> and JavaScript <script> element. Scripts of other types (JSON, templates) do not count. */
function embeddedElements(source: string, ejs: boolean): Embedded[] {
  const found: Embedded[] = [];
  let at = 0;
  for (const token of tokenize(source, ejs)) {
    const start = at;
    at += token.text.length;
    if (token.kind !== 'raw') continue;
    const open = new RegExp(`^<(style|script)\\b(?:${EJS_TAG}|"[^"]*"|'[^']*'|[^'">])*>`, 'i').exec(token.text);
    if (!open) continue;
    const type = /\stype\s*=\s*["']?([^"'\s>]+)/i.exec(open[0])?.[1].toLowerCase();
    const isCss = open[1].toLowerCase() === 'style';
    if (!isCss && type && !JS_SCRIPT_TYPES.includes(type)) continue;
    const close = /<\/\w+\s*>$/.exec(token.text)?.[0].length ?? 0;
    found.push({ kind: isCss ? 'css' : 'js', from: start + open[0].length, to: at - close, start, end: at });
  }
  return found;
}

/** The <style> or JavaScript <script> whose content holds the whole of [start, end), with its offsets. */
export function embeddedElementHolding(source: string, start: number, end: number, ejs: boolean): Embedded | undefined {
  return embeddedElements(source, ejs).find((e) => start >= e.from && end <= e.to);
}

/** The language of the <style> or JavaScript <script> whose content holds the whole of [start, end), or undefined. */
export function embeddedAt(source: string, start: number, end: number, ejs: boolean): 'css' | 'js' | undefined {
  return embeddedElementHolding(source, start, end, ejs)?.kind;
}

/**
 * The <style> or JavaScript <script> element that [start, end) selects as a whole, start and end
 * tags included (whitespace around them may be selected too), with its content offsets.
 */
export function embeddedElementAt(source: string, start: number, end: number, ejs: boolean): Embedded | undefined {
  return embeddedElements(source, ejs).find((e) => start <= e.start && end >= e.end && !source.slice(start, e.start).trim() && !source.slice(e.end, end).trim());
}

/**
 * Every start and end tag name, sorted: equal before and after when no tag was added or removed. The
 * HTML minifier completes markup (`<p>a` → `<p>a</p>`, a stray `</p>` → `<p></p>`), which is right
 * for a whole page but breaks a selection or an EJS template whose elements open in other branches.
 */
export function tagSignature(html: string, ejs: boolean): string {
  return tokenize(html, ejs)
    .filter((t) => t.kind === 'tag' || t.kind === 'raw')
    .map((t) => (t.text.startsWith('</') ? '/' : '') + tagName(t.text))
    .sort()
    .join(' ');
}

/** A raw element's start tag, body and end tag. */
const RAW_PARTS = new RegExp(String.raw`^(<[^\s/>]+(?:${EJS_TAG}|"[^"]*"|'[^']*'|[^'">])*>)([\s\S]*)(<\/[^>]*>)$`);

/** HTML's whitespace: unlike `\s`, not a non-breaking space, which the page shows. */
const HTML_WS = /[ \t\n\f\r]+/g;

/** A tag with whitespace outside quoted values and EJS tags collapsed: only that whitespace is layout. */
const normalizedTag = (tag: string): string =>
  tag
    .split(new RegExp(`(${EJS_TAG}|"[^"]*"|'[^']*')`))
    .map((part, i) => (i % 2 ? part : part.replace(HTML_WS, ' ').replace(/ ?= ?/g, '=').replace(/ ?(\/?>)$/, '$1')))
    .join('');

/**
 * The markup in order, for checking that formatting or minifying kept it: tag names (`/` for end tags)
 * and EJS tags verbatim, plus, `withAttributes`, each tag with its attributes, comments, the bodies
 * of <script>, <style>, <pre> and <textarea> as written (`joinPre`: <pre> and <textarea> with their
 * whitespace collapsed) and text runs with whitespace collapsed. A <script> body is never read as
 * tags, whatever its type (`application/ld+json`, `text/template`).
 */
export function markupSignature(html: string, ejs: boolean, withAttributes: boolean, joinPre = false): string[] {
  const collapse = (text: string): string => text.replace(HTML_WS, ' ').replace(/^ | $/g, '');
  const out: string[] = [];
  for (const token of tokenize(html, ejs)) {
    if (token.kind === 'ejs') out.push(token.text);
    else if (token.kind === 'tag') out.push(withAttributes ? normalizedTag(token.text) : (token.text.startsWith('</') ? '/' : '') + tagName(token.text));
    else if (token.kind === 'raw') {
      const [, open, body] = RAW_PARTS.exec(token.text) ?? ['', token.text, ''];
      const name = tagName(open);
      if (!withAttributes) out.push(name, '/' + name);
      else out.push(normalizedTag(open), joinPre && (name === 'pre' || name === 'textarea') ? collapse(body) : body, '/' + name);
    } else if (!withAttributes) continue;
    else if (token.kind === 'comment') out.push(token.text);
    else if (collapse(token.text)) out.push(collapse(token.text));
  }
  return out;
}
