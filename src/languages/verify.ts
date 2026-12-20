/**
 * Post-conditions for every format and minify result outside plain CSS: a result that fails is thrown
 * away and the document stays untouched. Lives in the lazy bundle (src/languages), never in the extension bundle.
 * Both texts are LF-normalized by the caller. Each language's check is added by its own task.
 */
import { lineCommentAt, opaqueEnd } from '../formatter/scan';
import { LANGUAGES, type CodeLanguage } from './meta';

export class SafetyError extends Error {
  constructor(reason: string) {
    super(`Safety check failed: ${reason}`);
    this.name = 'SafetyError';
  }
}

/** Throws a SafetyError when `after` is not `before` formatted. */
export async function verifyFormat(before: string, after: string, language: CodeLanguage): Promise<void> {
  switch (language) {
    case 'scss':
    case 'less':
      // Restoring again must change nothing: every value is spelled as written.
      if (restoreCssTokens(before, after, language) !== after) throw changesCode(language);
      return;
    case 'javascript':
    case 'javascriptreact':
    case 'typescript':
    case 'typescriptreact':
      return; // verified in Task 5
    case 'json':
    case 'jsonc':
    case 'yaml':
      return; // verified in Task 6
    case 'markdown':
      return; // verified in Task 7
    case 'html':
    case 'ejs':
      return; // verified in Task 8
    default: {
      const unhandled: never = language;
      throw new Error(`No format check for ${String(unhandled)}`);
    }
  }
}

/** Throws a SafetyError when `after` is not `before` minified. */
export async function verifyMinify(before: string, after: string, language: CodeLanguage): Promise<void> {
  void before;
  void after;
  switch (language) {
    case 'scss':
    case 'less':
    case 'javascript':
    case 'javascriptreact':
    case 'typescript':
    case 'typescriptreact':
    case 'json':
    case 'jsonc':
    case 'yaml':
    case 'markdown':
    case 'html':
    case 'ejs':
      return; // verified in Tasks 4–8
    default: {
      const unhandled: never = language;
      throw new Error(`No minify check for ${String(unhandled)}`);
    }
  }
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
