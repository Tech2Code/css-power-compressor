import postcss, { CssSyntaxError, type Root } from 'postcss';
import { optimize, resolveToggles } from './compressor/optimizer';
import { print } from './formatter/printer';
import type { CommentMode, TransformOptions, TransformResult } from './types';

/** The input is not valid CSS. Line and column are 1-based, relative to the input text. */
export class CssParseError extends Error {
  constructor(readonly reason: string, readonly line?: number, readonly column?: number) {
    super(line === undefined ? reason : `${reason} (line ${line}, column ${column ?? 1})`);
    this.name = 'CssParseError';
  }
}

export function parse(css: string, from?: string): Root {
  try {
    return postcss.parse(css, { from });
  } catch (error) {
    if (error instanceof CssSyntaxError) throw new CssParseError(error.reason, error.line, error.column);
    throw error;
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

const bytes = (s: string): number => Buffer.byteLength(s, 'utf8');

/**
 * Parse → filter comments → optimize (optional) → print. Throws CssParseError for invalid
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
  }
  const browserslist = opts.browserslist ? { query: opts.browserslist } : opts.from ? { path: opts.from } : {};
  const optimized = await optimize(root, resolveToggles(opts.level, opts.overrides), browserslist);
  const output = print(optimized, opts.layout, opts.comments === 'preserveAll');
  try {
    postcss.parse(output);
  } catch (error) {
    throw new Error(`Safety check failed: the result is not valid CSS, so nothing was changed. ${String(error)}`);
  }
  return { output, originalBytes: bytes(css), outputBytes: bytes(output), warnings };
}
