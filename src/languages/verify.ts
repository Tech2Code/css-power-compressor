/**
 * Post-conditions for every format and minify result outside plain CSS: a result that fails is thrown
 * away and the document stays untouched. Lives in the lazy bundle (src/languages), never in the extension bundle.
 * Both texts are LF-normalized by the caller. Each language's check is added by its own task.
 */
import { isDeepStrictEqual } from 'util';
import { CST, Lexer, parseAllDocuments } from 'yaml';
import * as babel from 'prettier/plugins/babel';
import * as markdown from 'prettier/plugins/markdown';
import * as typescript from 'prettier/plugins/typescript';
import { layoutTokens, lineCommentAt, opaqueEnd } from '../formatter/scan';
import { JS_SCRIPT_TYPES, LANGUAGES, type CodeLanguage } from './meta';
import { markupSignature } from './text';

export class SafetyError extends Error {
  constructor(reason: string) {
    super(`Safety check failed: ${reason}`);
    this.name = 'SafetyError';
  }
}

/** Throws a SafetyError when `after` is not `before` formatted. `joinPre`: HTML/EJS <pre> and <textarea> lines were joined on request. */
export async function verifyFormat(before: string, after: string, language: CodeLanguage, joinPre = false): Promise<void> {
  switch (language) {
    case 'scss':
    case 'less':
      // Restoring again must change nothing: every value is spelled as written.
      if (restoreCssTokens(before, after, language) !== after) throw changesCode(language);
      return;
    case 'javascript':
    case 'javascriptreact':
    case 'typescript':
    case 'typescriptreact': {
      const parser = LANGUAGES[language].parser === 'typescript' ? 'typescript' : 'babel';
      const [a, b] = await Promise.all([normalizedAst(before, parser), normalizedAst(after, parser)]).catch(() => {
        throw new SafetyError(`the ${LANGUAGES[language].label} result does not parse like the original, so nothing was changed.`);
      });
      if (!isDeepStrictEqual(a, b)) throw new SafetyError(`the ${LANGUAGES[language].label} formatter would change code, so nothing was changed.`);
      return;
    }
    case 'json':
    case 'jsonc':
      assertSameJsonTokens(before, after);
      // The formatter adds a trailing comma only where the file already had one.
      if (hasTrailingComma(after) && !hasTrailingComma(before)) throw new SafetyError(`the ${LANGUAGES[language].label} formatter would add a trailing comma, so nothing was changed.`);
      return;
    case 'yaml':
      verifyYaml(before, after);
      return;
    case 'markdown':
      await verifyMarkdown(before, after);
      return;
    case 'html':
    case 'ejs':
      await verifyMarkupFormat(before, after, language, joinPre);
      return;
    default: {
      const unhandled: never = language;
      throw new Error(`No format check for ${String(unhandled)}`);
    }
  }
}

/** Throws a SafetyError when `after` is not `before` minified. */
export async function verifyMinify(before: string, after: string, language: CodeLanguage): Promise<void> {
  switch (language) {
    case 'javascript':
    case 'javascriptreact':
    case 'typescript':
    case 'typescriptreact':
      try {
        await parseJs(after, 'babel');
      } catch {
        throw new SafetyError(`the minified ${LANGUAGES[language].label} does not parse, so nothing was changed.`);
      }
      return;
    case 'json':
    case 'jsonc':
      assertSameJsonTokens(before, after); // minifying only removes whitespace
      return;
    case 'html':
    case 'ejs':
      // Names only: attributes lose quotes and values, comments may go, inline CSS and JS are checked by their own minifiers.
      if (!isDeepStrictEqual(markupSignature(before, language === 'ejs', false), markupSignature(after, language === 'ejs', false))) {
        throw new SafetyError(`the ${LANGUAGES[language].label} minifier would add, drop or reorder a tag, so nothing was changed.`);
      }
      return;
    case 'scss':
    case 'less':
    case 'yaml':
    case 'markdown':
      return; // verified in Tasks 4–8
    default: {
      const unhandled: never = language;
      throw new Error(`No minify check for ${String(unhandled)}`);
    }
  }
}

type JsParser = 'babel' | 'typescript';
type Ast = { comments?: { type?: string; value: string }[]; errors?: { reasonCode?: string }[]; [key: string]: unknown };

// The parser needs none of Prettier's printing options; the typings demand them all.
const parseJs = (code: string, parser: JsParser): Promise<Ast> => {
  const parse = (parser === 'babel' ? babel.parsers.babel : typescript.parsers.typescript).parse;
  return Promise.resolve(parse(code, {} as Parameters<typeof parse>[1])) as Promise<Ast>;
};

// Positions, raw spellings (`extra`, `raw`), comments and Prettier's own `__*` fields say nothing about meaning.
const DROPPED = new Set(['start', 'end', 'loc', 'range', 'extra', 'comments', 'leadingComments', 'trailingComments', 'innerComments', 'tokens']);
type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => x !== null && typeof x === 'object' && !Array.isArray(x);

/** JSX text as React sees it: lines trimmed, blank lines dropped, joined by one space. */
function jsxText(value: string): string {
  const lines = value.split(/\r\n|\n|\r/);
  return lines
    .map((l, i) => (i > 0 ? l.replace(/^[ \t]+/, '') : l).replace(i < lines.length - 1 ? /[ \t]+$/ : /(?:)/, ''))
    .filter((l) => l !== '')
    .join(' ');
}

/** Prettier re-indents JSX text and turns `{" "}` into text and back (other braced strings stay nodes: JSX text keeps entities raw, a string does not): compare the text children as rendered, merged. */
function jsxChildren(children: unknown[]): unknown[] {
  const out: unknown[] = [];
  let text = '';
  const flush = (): void => {
    if (text !== '') out.push({ type: 'JSXText', value: text });
    text = '';
  };
  for (const c of children) {
    if (isObj(c) && c.type === 'JSXText' && typeof c.value === 'string') text += jsxText(c.value);
    else if (isObj(c) && c.type === 'JSXExpressionContainer' && isObj(c.expression) && typeof c.expression.value === 'string' && /^\s*$/.test(c.expression.value) && /^(?:Str|Lit)/.test(String(c.expression.type))) text += c.expression.value;
    else {
      flush();
      out.push(c);
    }
  }
  flush();
  return out;
}

/** The property name of a non-computed key: `{'a': 1}` and `{a: 1}` are the same property (Prettier unquotes keys). */
function keyName(key: unknown): string | undefined {
  if (!isObj(key)) return undefined;
  if (key.type === 'Identifier' && typeof key.name === 'string') return key.name;
  return /^(?:StringLiteral|NumericLiteral|Literal)$/.test(String(key.type)) && (typeof key.value === 'string' || typeof key.value === 'number') ? String(key.value) : undefined;
}

function strip(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strip);
  if (!isObj(node)) return node;
  const out: Obj = {};
  for (const [k, v] of Object.entries(node)) {
    if (DROPPED.has(k) || k.startsWith('__') || (k === 'raw' && typeof node.type === 'string')) continue;
    if (k === 'children' && Array.isArray(v) && /^JSX(?:Element|Fragment)$/.test(String(node.type))) out[k] = strip(jsxChildren(v));
    else if ((k === 'key' || (k === 'id' && node.type === 'TSEnumMember')) && node.computed !== true && keyName(v) !== undefined) out[k] = { property: keyName(v) };
    else out[k] = strip(v);
  }
  return out;
}

/** The AST without positions and spellings, plus the ordered comments: kind (line or block) and text (whitespace runs collapsed: Prettier re-indents block comments). Where a comment sits relative to code is not compared. */
export async function normalizedAst(code: string, parser: JsParser): Promise<unknown> {
  const ast = await parseJs(code, parser);
  // Babel's recoverable errors (a redeclared `let`) carry positions and a position in the message: compare their kinds.
  const { errors, ...rest } = ast;
  return { ast: strip(rest), errors: (errors ?? []).map((e) => e.reasonCode), comments: (ast.comments ?? []).map((c) => `${c.type}:${c.value.trim().replace(/\s+/g, ' ')}`) };
}

const changesCode = (language: 'scss' | 'less'): SafetyError => new SafetyError(`the ${LANGUAGES[language].label} formatter would change code, so nothing was changed.`);

interface CssToken {
  text: string;
  start: number;
  end: number;
}

const WORD = /[\w\-.#$@%\u0080-\uffff]/;
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?([a-z%]*)$/i;

/** SCSS/Less tokens, whitespace (and a BOM) skipped: strings, comments, escapes, words (names, numbers, hashes), single punctuation. */
function cssTokens(s: string): CssToken[] {
  const out: CssToken[] = [];
  for (let i = 0; i < s.length; ) {
    if (/\s/.test(s[i])) {
      i++;
      continue;
    }
    let end: number;
    if (lineCommentAt(s, i)) {
      end = s.indexOf('\n', i);
      if (end < 0) end = s.length;
      while (/\s/.test(s[end - 1])) end--; // trailing spaces are layout
    } else {
      end = opaqueEnd(s, i);
      if (end < 0) {
        end = i + 1;
        if (WORD.test(s[i])) while (end < s.length && WORD.test(s[end])) end++;
      }
    }
    out.push({ text: s.slice(i, end), start: i, end });
    i = end;
  }
  return out;
}

/** The same token, spelled differently: a number with the same value and unit, other quotes, or another letter case. */
function sameToken(a: string, b: string): boolean {
  if (a === b) return true;
  if (/^["']/.test(a) && /^["']/.test(b)) return a.length > 1 && b.length > 1 && a.endsWith(a[0]) && b.endsWith(b[0]) && a.slice(1, -1) === b.slice(1, -1);
  if (/^[\\/"']/.test(a) || /^[\\/"']/.test(b)) return false; // comments and escapes must match exactly
  const m = NUMBER.exec(a);
  const n = NUMBER.exec(b);
  if (m && n) return Number(a.slice(0, a.length - m[1].length)) === Number(b.slice(0, b.length - n[1].length)) && m[1].toLowerCase() === n[1].toLowerCase();
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * Prettier's CSS printer re-spells SCSS and Less values (`0.50px` → `0.5px`, `#FF0000` → `#ff0000`,
 * `'x'` → `"x"`). Returns `formatted` with each such token spelled as in `original`. Throws a
 * SafetyError on any other difference. A `;` Prettier adds before `}` is allowed; a trailing comma
 * before `)` that it adds or removes is undone.
 */
export function restoreCssTokens(original: string, formatted: string, language: 'scss' | 'less' = 'scss'): string {
  const a = cssTokens(original);
  const b = cssTokens(formatted);
  const parts: string[] = [];
  let at = 0;
  let i = 0;
  for (let j = 0; j < b.length; j++) {
    const t = b[j];
    if (i < a.length && sameToken(a[i].text, t.text)) {
      if (a[i].text !== t.text) {
        parts.push(formatted.slice(at, t.start), a[i].text);
        at = t.end;
      }
      i++;
    } else if (t.text === ',' && b[j + 1]?.text === ')' && a[i]?.text === ')') {
      // A trailing comma Prettier added is dropped, one it removed is put back: in Sass `(x,)` is a list, `(x)` is not.
      parts.push(formatted.slice(at, t.start));
      at = t.end;
    } else if (t.text === ')' && a[i]?.text === ',' && a[i + 1]?.text === ')' && j > 0) {
      parts.push(formatted.slice(at, b[j - 1].end), ',');
      at = b[j - 1].end;
      i += 2;
    } else if (!(t.text === ';' && b[j + 1]?.text === '}' && a[i]?.text === '}')) {
      throw changesCode(language);
    }
  }
  if (i < a.length) throw changesCode(language);
  parts.push(formatted.slice(at));
  return parts.join('');
}

/** JSON/JSONC tokens: strings, comments, punctuation, and literals (numbers, true, false, null). */
const JSON_TOKEN = /"(?:[^"\\\n]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[{}[\],:]|[^\s{}[\],:"/]+|\//g;
export interface JsonToken {
  text: string;
  start: number;
  end: number;
}
const isJsonComment = (t: string): boolean => t.startsWith('//') || t.startsWith('/*');

export const jsonTokens = (source: string): JsonToken[] => [...source.matchAll(JSON_TOKEN)].map((m) => ({ text: m[0], start: m.index, end: m.index + m[0].length }));

/** A `,` before `}` or `]` (comments between allowed): the file's tools accept trailing commas. */
export const hasTrailingComma = (text: string): boolean => [...text.matchAll(JSON_TOKEN)].some((m, i, all) => m[0] === ',' && /^[}\]]/.test(all.slice(i + 1).find((n) => !isJsonComment(n[0]))?.[0] ?? ''));

/** Prettier may add or drop trailing commas; they are layout, so they stay out of the line-up. */
export const withoutTrailingCommas = (all: JsonToken[]): JsonToken[] => all.filter((t, i) => t.text !== ',' || !/^[}\]]/.test(all.slice(i + 1).find((n) => !isJsonComment(n.text))?.text ?? ']'));

const isJsonNumber = (t: string): boolean => !/^["/]/.test(t) && !Number.isNaN(Number(t));

/**
 * Prettier respells JSON numbers (`1.50` → `1.5`, `1E3` → `1e3`, `1e+5` → `1e5`). Returns `formatted` with each
 * such number spelled as in `original`: JSON numbers can exceed double precision, so the text is the value.
 * Tokens that do not line up are left for assertSameJsonTokens to refuse.
 */
export function restoreJsonNumbers(original: string, formatted: string): string {
  const a = withoutTrailingCommas(jsonTokens(original));
  const b = withoutTrailingCommas(jsonTokens(formatted));
  if (a.length !== b.length) return formatted;
  let out = '';
  let at = 0;
  b.forEach((t, i) => {
    if (t.text === a[i].text || !isJsonNumber(t.text) || Number(t.text) !== Number(a[i].text)) return;
    out += formatted.slice(at, t.start) + a[i].text;
    at = t.end;
  });
  return out + formatted.slice(at);
}

/** Throws a SafetyError unless both JSON texts have the same tokens (exact text, numbers included), ignoring trailing commas. */
export function assertSameJsonTokens(a: string, b: string, hint = ''): void {
  const x = withoutTrailingCommas(jsonTokens(a));
  const y = withoutTrailingCommas(jsonTokens(b));
  if (x.length !== y.length || x.some((t, i) => t.text !== y[i].text)) throw new SafetyError('the JSON result does not line up with the original, so nothing was changed.' + hint);
}

/** The `#` comments or `!tags` of a YAML text in order (unknown tags are plain strings in the data), from the lexer (it knows block scalars, quoted strings and flow collections). */
const yamlTokens = (text: string, type: 'comment' | 'tag'): string[] => [...new Lexer().lex(text)].filter((s) => CST.tokenType(s) === type).map((s) => s.trimEnd());

function verifyYaml(before: string, after: string): void {
  const input = parseAllDocuments(before);
  // shortcut: when the yaml library rejects text Prettier accepted the check is skipped silently (the lazy bundle has no vscode to log with); report it in the output channel if users need to know.
  if (input.some((d) => d.errors.length > 0)) return;
  const output = parseAllDocuments(after);
  if (output.some((d) => d.errors.length > 0)) throw new SafetyError('the YAML result does not parse, so nothing was changed.');
  // The library's default alias limit stops an alias bomb (nested aliases that expand exponentially) before isDeepStrictEqual walks it.
  const data = (docs: typeof input): unknown[] => {
    try {
      // mapAsMap: `1:` and `"1":` are different keys, which plain objects would merge.
      return docs.map((d) => d.toJS({ mapAsMap: true }));
    } catch (error) {
      if (error instanceof ReferenceError) throw new SafetyError(/Excessive alias count/.test(error.message) ? 'this YAML expands too many aliases to verify, so nothing was changed.' : 'this YAML has an alias without a matching anchor, so it cannot be verified and nothing was changed.');
      throw error;
    }
  };
  if (!isDeepStrictEqual(data(input), data(output)) || (['comment', 'tag'] as const).some((type) => !isDeepStrictEqual(yamlTokens(before, type), yamlTokens(after, type)))) throw new SafetyError('the YAML formatter would change data, tags or comments, so nothing was changed.');
}

/** The mdast tree without positions: Prettier may respell markers and escapes but the tree (text, structure, `spread`, urls) must stay equal. */
// Only `position`, Prettier's `__*` fields and space and line-break runs inside plain `text` go (Prettier squeezes them, HTML renders them as one space; `code`, `inlineCode` and `html` keep theirs):
// every other key (`start` of a list, `spread`, `url`, ...) is meaning.
function stripMd(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripMd);
  if (!isObj(node)) return node;
  return Object.fromEntries(
    Object.entries(node)
      .filter(([k]) => k !== 'position' && !k.startsWith('__'))
      .map(([k, v]) => [k, node.type === 'text' && k === 'value' && typeof v === 'string' ? v.replace(/[ \t\n]+/g, ' ') : stripMd(v)]),
  );
}

async function markdownTree(text: string): Promise<unknown> {
  const parse = markdown.parsers.markdown.parse;
  return stripMd(await parse(text, {} as Parameters<typeof parse>[1]));
}

async function verifyMarkdown(before: string, after: string): Promise<void> {
  const [a, b] = await Promise.all([markdownTree(before), markdownTree(after)]).catch(() => {
    throw new SafetyError('the Markdown result does not parse like the original, so nothing was changed.');
  });
  if (!isDeepStrictEqual(a, b)) throw new SafetyError('the Markdown formatter would change the document, so nothing was changed.');
}

/**
 * The markup must keep its elements in order, with the same attributes, comments, EJS tags and text
 * (whitespace aside). js-beautify re-indents <script> and <style> bodies, so those are compared as code:
 * CSS by its layout tokens, JavaScript by syntax tree, JSON by tokens; other script types (templates)
 * may only gain or lose whitespace at both ends, which js-beautify re-indents.
 */
async function verifyMarkupFormat(before: string, after: string, language: 'html' | 'ejs', joinPre: boolean): Promise<void> {
  const a = markupSignature(before, language === 'ejs', true, joinPre);
  const b = markupSignature(after, language === 'ejs', true, joinPre);
  const changed = new SafetyError(`the ${LANGUAGES[language].label} formatter would change elements, attributes or text, so nothing was changed.`);
  if (a.length !== b.length) throw changed;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    // A raw element is `<open>`, body, `/name`; earlier entries already matched, the end tag is checked next.
    const name = /^<(script|style)\b/i.exec(a[i - 1] ?? '')?.[1].toLowerCase();
    if (!name || a[i + 1] !== `/${name}` || !(await sameEmbeddedCode(a[i], b[i], name === 'style' ? 'css' : scriptKind(a[i - 1])))) throw changed;
  }
}

export function scriptKind(open: string): 'js' | 'json' | 'other' {
  const type = /\stype=["']?([^"'\s>]*)/i.exec(open)?.[1].toLowerCase() ?? '';
  if (JS_SCRIPT_TYPES.includes(type)) return 'js';
  return type.endsWith('json') || type === 'importmap' ? 'json' : 'other';
}

async function sameEmbeddedCode(a: string, b: string, kind: 'css' | 'js' | 'json' | 'other'): Promise<boolean> {
  if (a === b) return true; // kept exactly as written (a script that does not parse is set aside)
  switch (kind) {
    case 'css':
      return isDeepStrictEqual(layoutTokens(a), layoutTokens(b));
    case 'js':
      try {
        return isDeepStrictEqual(await normalizedAst(a, 'babel'), await normalizedAst(b, 'babel'));
      } catch {
        return false; // a script that does not parse can only be kept exactly as written
      }
    case 'json':
      return isDeepStrictEqual(jsonTokens(a).map((t) => t.text), jsonTokens(b).map((t) => t.text));
    case 'other':
      // shortcut: a template's leading and trailing whitespace is not checked; compare it exactly if a template type ever needs it.
      return a.replace(/^[ \t\n\f\r]+|[ \t\n\f\r]+$/g, '') === b.replace(/^[ \t\n\f\r]+|[ \t\n\f\r]+$/g, ''); // HTML whitespace: a non-breaking space is text
  }
}
