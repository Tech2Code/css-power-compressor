import { readFileSync } from 'fs';
import { join } from 'path';
import { transform } from '../../src/engine';
import { builtInLayout } from '../../src/formatter/layouts';
import type { CommentMode, FormatMode, Layout, OptimizationLevel, OptimizerOverrides } from '../../src/types';

export const fixture = (name: string): string => readFileSync(join(__dirname, '..', '..', '..', 'tests', 'fixtures', name), 'utf8');

export interface RunOptions {
  level?: OptimizationLevel;
  comments?: CommentMode;
  overrides?: OptimizerOverrides;
  layout?: Partial<Layout>;
  patterns?: string[];
}

/** Runs the engine with a built-in layout (plus optional layout tweaks). */
export async function run(css: string, mode: Exclude<FormatMode, 'custom'>, o: RunOptions = {}): Promise<string> {
  const result = await transform(css, {
    layout: { ...builtInLayout(mode), ...o.layout },
    level: o.level ?? 'none',
    comments: o.comments ?? 'preserveAll',
    overrides: o.overrides,
    preserveCommentPatterns: o.patterns,
    browserslist: 'defaults',
  });
  return result.output;
}
