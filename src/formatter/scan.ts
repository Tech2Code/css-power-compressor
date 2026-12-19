/**
 * String-aware helpers for selectors, values and at-rule preludes.
 * Strings, comments and escapes are "opaque": copied byte for byte, never re-spaced.
 */

const WS = /[ \t\n\r\f]/;
const HEX = /[0-9a-fA-F]/;

/** If an opaque token starts at `i`, returns the index just past it; otherwise -1. */
export function opaqueEnd(s: string, i: number): number {
  const c = s[i];
  if (c === '\\') {
    let j = i + 1;
    let n = 0;
    while (n < 6 && j < s.length && HEX.test(s[j])) { j++; n++; }
    if (n === 0) return Math.min(j + 1, s.length);
    // A hex escape swallows one following whitespace (`\31 23`), which must survive.
    if (s[j] === '\r' && s[j + 1] === '\n') return j + 2;
    return j < s.length && WS.test(s[j]) ? j + 1 : j;
  }
  if (c === '"' || c === "'") {
    let j = i + 1;
    while (j < s.length && s[j] !== c) j += s[j] === '\\' ? 2 : 1;
    return Math.min(j + 1, s.length);
  }
  if (c === '/' && s[i + 1] === '*') {
    const end = s.indexOf('*/', i + 2);
    return end < 0 ? s.length : end + 2;
  }
  return -1;
}

/** Collapses every whitespace run outside opaque tokens to one space and trims. */
export function collapseWhitespace(s: string): string {
  let out = '';
  let i = 0;
  while (i < s.length) {
    const end = opaqueEnd(s, i);
    if (end >= 0) { out += s.slice(i, end); i = end; continue; }
    if (WS.test(s[i])) {
      while (i < s.length && WS.test(s[i])) i++;
      out += ' ';
      continue;
    }
    out += s[i++];
  }
  return out.trim();
}

/** Splits on `sep` at nesting depth 0 (outside (), [], {} and opaque tokens). Parts are not trimmed. */
export function splitTopLevel(s: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  let i = 0;
  while (i < s.length) {
    const end = opaqueEnd(s, i);
    if (end >= 0) { i = end; continue; }
    const c = s[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if ((c === ')' || c === ']' || c === '}') && depth > 0) depth--;
    else if (c === sep && depth === 0) { parts.push(s.slice(start, i)); start = i + 1; }
    i++;
  }
  parts.push(s.slice(start));
  return parts;
}

/**
 * Widens lines `first`–`last` (0-based) of `text` until their brackets balance: no `}`, `]` or `)`
 * in them closes what opened above, and everything opened in them closes in them. Strings, comments
 * and escapes are skipped; `lineComments` also skips `//` comments (SCSS, Less, JSONC), except after
 * `:` or `(` (`url(//cdn…)`, `http://`). Format Selection uses it, as VS Code widens a range to whole blocks.
 */
export function balanceLines(text: string, first: number, last: number, lineComments: boolean): [number, number] {
  const startDepth = [0]; // depth at the start of each line (one extra entry: the end of the text)
  const lowest: number[] = []; // lowest depth reached on each line
  let depth = 0;
  let low = 0;
  const newline = (): void => {
    lowest.push(low);
    startDepth.push(depth);
    low = depth;
  };
  for (let i = 0; i < text.length; ) {
    const c = text[i];
    if (c === '\n') {
      newline();
      i++;
      continue;
    }
    if (lineComments && c === '/' && text[i + 1] === '/' && !/[:(]/.test(text[i - 1] ?? '')) {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    const end = opaqueEnd(text, i);
    if (end >= 0) {
      for (let k = i; k < end; k++) if (text[k] === '\n') newline();
      i = end;
      continue;
    }
    if ('{[('.includes(c)) depth++;
    else if ('}])'.includes(c)) low = Math.min(low, --depth);
    i++;
  }
  lowest.push(low);
  startDepth.push(depth);
  for (;;) {
    const base = startDepth[first];
    let min = base;
    for (let n = first; n <= last; n++) min = Math.min(min, lowest[n]);
    if (min < base && first > 0) {
      // Up to the line that opens the block a selected line closes.
      do first--;
      while (first > 0 && startDepth[first] > min);
    } else if (startDepth[last + 1] > base && last < lowest.length - 1) {
      // Down to the line that closes what the selection opens.
      do last++;
      while (last < lowest.length - 1 && startDepth[last + 1] > base);
    } else return [first, last];
  }
}

const COMBINATOR = /[>+~]/;

/**
 * Normalizes whitespace around the `>`, `+` and `~` combinators of one complex selector
 * (whitespace must already be collapsed). Only depth 0 is touched: `:nth-child(2n+1)`
 * and `[a~=b]` are left alone.
 */
export function spaceCombinators(selector: string, spaced: boolean): string {
  let out = '';
  let depth = 0;
  let i = 0;
  while (i < selector.length) {
    const end = opaqueEnd(selector, i);
    if (end >= 0) { out += selector.slice(i, end); i = end; continue; }
    const c = selector[i];
    if (c === '(' || c === '[') depth++;
    else if ((c === ')' || c === ']') && depth > 0) depth--;
    if (depth === 0 && COMBINATOR.test(c)) {
      let j = i;
      while (j < selector.length && COMBINATOR.test(selector[j])) j++;
      const token = selector.slice(i, j);
      out = out.trimEnd();
      out += out === '' ? token + (spaced ? ' ' : '') : spaced ? ` ${token} ` : token;
      while (j < selector.length && selector[j] === ' ') j++;
      i = j;
      continue;
    }
    out += c;
    i++;
  }
  return out.trim();
}
