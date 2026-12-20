import postcss, { CssSyntaxError, type Root } from 'postcss';
import { optimize, resolveToggles } from './compressor/optimizer';
import { print } from './formatter/printer';
import { layoutTokens } from './formatter/scan';
import { ParseError } from './errors';
import type { CommentMode, TransformOptions, TransformResult } from './types';

export { ParseError };

export function parse(css: string, from?: string): Root {
  let root: Root;
  try {
    root = postcss.parse(css, { from });
  } catch (error) {
    if (error instanceof CssSyntaxError) throw new ParseError(error.reason, error.line, error.column);
    throw error;
  }
  // `{ … }` with no selector parses, but browsers drop it and cssnano deletes it without a word. It is
  // what a selection that starts after a selector looks like (`.poem| { … }`), and the rule would be lost.
  root.walkRules((rule) => {
    if (rule.selector.trim() === '') {
      throw new ParseError('A rule has no selector. If you selected part of the CSS, start the selection at a selector', rule.source?.start?.line, rule.source?.start?.column);
    }
  });
  return root;
}

/** Offset after the whitespace and whole comments that follow `at` (or, backwards, precede it). */
function skipSpace(css: string, at: number, step: 1 | -1, limit: number): number {
  for (;;) {
    while (step === 1 ? at < limit && /\s/.test(css[at]) : at > limit && /\s/.test(css[at - 1])) at += step;
    if (step === 1 && css.startsWith('/*', at)) {
      const close = css.indexOf('*/', at + 2);
      if (close === -1 || close + 2 > limit) return at;
      at = close + 2;
    } else if (step === -1 && at - 2 >= limit && css.startsWith('*/', at - 2)) {
      const open = css.lastIndexOf('/*', at - 3);
      if (open < limit) return at;
      at = open;
    } else return at;
  }
}

/**
 * A selection of CSS is processed on its own, so it must start and end between statements, as a
 * JavaScript selection must be whole statements. Selecting from the middle of a selector (`.poem| { … }`)
 * or ending in the middle of a value (`grid-template-areas:|` with the strings on the next lines) makes
 * a fragment that still parses, and its result would replace text it does not cover. `lo`/`hi` bound
 * the stylesheet (the content of a <style>). Throws a ParseError when the selection is not whole.
 */
export function assertWholeCssStatements(text: string, start: number, end: number, lo = 0, hi = text.length): void {
  const before = skipSpace(text, start, -1, lo);
  const after = skipSpace(text, end, 1, hi);
  const last = skipSpace(text, end, -1, start);
  const okStart = before === lo || '{};'.includes(text[before - 1]);
  const okEnd = after === hi || '};'.includes(text[after]) || (last > start && '};'.includes(text[last - 1]));
  if (!okStart || !okEnd) {
    throw new ParseError('Select whole rules or declarations: the selection starts or ends inside a selector or a value, and processing that part alone could break the CSS');
  }
}

export function compileCommentPatterns(patterns: readonly string[], warnings: string[]): RegExp[] {
  const compiled: RegExp[] = [];
  for (const p of patterns) {
    try {
      compiled.push(new RegExp(p));
    } catch {
      warnings.push(`Ignored invalid comment pattern: ${p}`);
    }
  }
  return compiled;
}

/** Comment text excludes the delimiters: `/*! x *\/` has text `! x`. */
export function keepComment(text: string, mode: CommentMode, patterns: readonly RegExp[]): boolean {
  if (mode === 'preserveAll') return true;
  if (mode === 'removeAll') return false;
  return text.startsWith('!') || /@(license|preserve)\b/i.test(text) || patterns.some((r) => r.test(text));
}

/** A format-only run may change whitespace and optional `;` only; anything else is a printer bug. */
export function assertSameLayoutTokens(before: string, after: string): void {
  const a = layoutTokens(before);
  const b = layoutTokens(after);
  if (a.length !== b.length || a.some((t, i) => t !== b[i])) {
    throw new Error('Safety check failed: formatting would change more than whitespace, so nothing was changed.');
  }
}

const bytes = (s: string): number => Buffer.byteLength(s, 'utf8');

/**
 * Parse → filter comments → optimize (optional) → print. Throws ParseError for invalid
 * input; never returns output that fails to parse.
 */
export async function transform(css: string, opts: TransformOptions): Promise<TransformResult> {
  const warnings: string[] = [];
  const root = parse(css, opts.from);
  if (opts.comments !== 'preserveAll') {
    const patterns = compileCommentPatterns(opts.preserveCommentPatterns ?? [], warnings);
    root.walkComments((c) => {
      if (!keepComment(c.text, opts.comments, patterns)) c.remove();
    });
    // Comments inside a value, selector or at-rule prelude live in raws, not as nodes. Drop those raws:
    // cssnano's whitespace plugin otherwise copies them into the value, and the comment survives
    // "remove all" (Bootstrap: `content: var(--d, "/") /* rtl: … */`).
    root.walkDecls((d) => {
      delete d.raws.value;
    });
    root.walkRules((r) => {
      delete r.raws.selector;
    });
    root.walkAtRules((a) => {
      delete a.raws.params;
    });
  }
  const browserslist = opts.browserslist ? { query: opts.browserslist } : opts.from ? { path: opts.from } : {};
  const optimized = await optimize(root, resolveToggles(opts.level, opts.overrides), browserslist);
  const before = opts.level === 'none' ? optimized.toString() : '';
  const output = print(optimized, opts.layout, opts.comments === 'preserveAll');
  if (opts.level === 'none') assertSameLayoutTokens(before, output);
  try {
    postcss.parse(output);
  } catch (error) {
    throw new Error(`Safety check failed: the result is not valid CSS, so nothing was changed. ${String(error)}`);
  }
  return { output, originalBytes: bytes(css), outputBytes: bytes(output), warnings };
}
