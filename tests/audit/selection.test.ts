/**
 * Selection audit: every selection of whole lines (CSS also from mid-line points) in the audit
 * fixtures is processed the way the extension processes a selection. Whatever is accepted must leave
 * the whole file meaning the same; the rest must be refused. These sweeps found the bugs fixed in
 * 2.0.1 (a CSS rule deleted when the selection started after its selector, a value cut in two,
 * `1 + 2` minified to nothing, YAML and Markdown broken by Format Selection). Slow: npm run test:audit.
 */
import assert from 'assert/strict';
import { readFileSync } from 'fs';
import { join } from 'path';
import postcss from 'postcss';
import { runInNewContext } from 'vm';
import { assertWholeCssStatements, transform } from '../../src/engine';
import { builtInLayout } from '../../src/formatter/layouts';
import { assertWholeStatements, formatCode, formatLines, minifyCode, type CodeLanguage } from '../../src/languages';
import type { OptimizationLevel } from '../../src/types';

const fixture = (...path: string[]): string => readFileSync(join(__dirname, '..', '..', '..', 'tests', 'fixtures', ...path), 'utf8').replace(/\r\n/g, '\n');
const lineStarts = (text: string): number[] => {
  const starts = [0];
  for (const line of text.split('\n').slice(0, -1)) starts.push(starts[starts.length - 1] + line.length + 1);
  return starts;
};
const opts = (level: OptimizationLevel, mode: 'minify' | 'pretty') => ({ layout: builtInLayout(mode), level, comments: 'preserveImportant' as const, browserslist: 'defaults' });

/** (context, selector, property) of every declaration after Production: what a stylesheet styles. */
async function styled(css: string): Promise<Set<string>> {
  const set = new Set<string>();
  postcss.parse((await transform(css, opts('advanced', 'minify'))).output).walkDecls((d) => {
    const ctx: string[] = [];
    for (let p = d.parent?.parent; p && p.type !== 'root'; p = p.parent) ctx.unshift(p.type === 'rule' ? (p as postcss.Rule).selector : `@${(p as postcss.AtRule).name} ${(p as postcss.AtRule).params}`);
    for (const sel of ((d.parent as postcss.Rule).selector ?? '').split(',')) set.add(`${ctx.join(' / ')} | ${sel.trim()} | ${d.prop}`);
  });
  return set;
}

describe('audit: selections', function () {
  this.timeout(30 * 60 * 1000);

  for (const [file, window] of [[['site.css'], 1000], [['modern.css'], 25], [['audit', 'sample.css'], 1000]] as const) {
    it(`CSS ${file.join('/')}: an accepted selection keeps every selector and property (Production and Format)`, async () => {
      const css = fixture(...file);
      const lines = css.split('\n');
      const starts = lineStarts(css);
      const expected = await styled(css);
      const points = new Set<number>();
      lines.forEach((l, i) => {
        points.add(starts[i]).add(starts[i] + l.length - l.trimStart().length);
        const brace = l.indexOf('{');
        if (brace > 0) points.add(starts[i] + brace - 1).add(starts[i] + brace).add(starts[i] + brace + 1);
      });
      const bugs: string[] = [];
      let accepted = 0;
      for (const s of points) {
        for (let j = 0; j < lines.length; j++) {
          const e = starts[j] + lines[j].length;
          if (e <= s || css.slice(s, e).split('\n').length > window) continue;
          for (const [level, mode] of [['advanced', 'minify'], ['none', 'pretty']] as const) {
            let out: string;
            try {
              assertWholeCssStatements(css, s, e);
              out = (await transform(css.slice(s, e), opts(level, mode))).output.replace(/\n+$/, '');
            } catch {
              continue;
            }
            accepted++;
            const whole = css.slice(0, s) + out + css.slice(e);
            const after = await styled(whole).catch(() => new Set<string>(['(does not parse)']));
            if ([...expected].some((x) => !after.has(x)) || after.size !== expected.size) bugs.push(`${level}/${mode} ${JSON.stringify(css.slice(s, e).slice(0, 50))}`);
          }
        }
      }
      assert.ok(accepted > 50, `only ${accepted} selections were accepted`);
      assert.deepEqual(bugs.slice(0, 5), []);
    });
  }

  it('JavaScript: an accepted selection, minified or formatted alone, leaves the program\'s result the same', async () => {
    const code = fixture('audit', 'sample.js');
    const run = (src: string): string => {
      try {
        const ctx: { __out?: unknown } = {};
        runInNewContext(`${src}\n;this.__out = out`, ctx, { timeout: 1000 });
        return JSON.stringify(ctx.__out);
      } catch (error) {
        return `THROW ${String(error)}`;
      }
    };
    const expected = run(code);
    const lines = code.split('\n');
    const starts = lineStarts(code);
    const bugs: string[] = [];
    let accepted = 0;
    for (let i = 0; i < lines.length; i++) {
      for (let j = i; j < lines.length; j++) {
        const [s, e] = [starts[i], starts[j] + lines[j].length];
        try {
          await assertWholeStatements(code, s, e);
        } catch {
          continue;
        }
        for (const action of ['minify', 'format']) {
          const part = code.slice(s, e);
          let out: string;
          try {
            out = action === 'minify' ? await minifyCode(part, 'javascript', 'removeAll') : (await formatCode(part, 'javascript', { tabWidth: 2, useTabs: false })).replace(/\n$/, '');
          } catch {
            continue; // refused with an error (`return` outside its function, say): the file is left as it was
          }
          accepted++;
          if (run(code.slice(0, s) + out + code.slice(e)) !== expected) bugs.push(`${action} lines ${i + 1}-${j + 1}`);
        }
      }
    }
    assert.ok(accepted > 100, `only ${accepted} selections were accepted`);
    assert.deepEqual(bugs.slice(0, 5), []);
  });

  for (const [file, language] of [['sample.scss', 'scss'], ['sample.less', 'less'], ['sample.json', 'json'], ['sample.ts', 'typescript'], ['sample.js', 'javascript']] as [string, CodeLanguage][]) {
    it(`Format Selection, ${language}: formatting a selection and then the whole file equals formatting the whole file`, async () => {
      const doc = fixture('audit', file);
      const lines = doc.split('\n');
      const options = { tabWidth: 2, useTabs: false };
      const canonical = await formatCode(doc, language, options);
      const bugs: string[] = [];
      for (let i = 0; i < lines.length; i++) {
        for (let j = i; j < lines.length; j++) {
          const edit = await formatLines(doc, language, options, i, j).catch(() => undefined);
          if (!edit) continue;
          const whole = [...lines.slice(0, edit.from), edit.text, ...lines.slice(edit.to + 1)].join('\n');
          if ((await formatCode(whole, language, options).catch(() => 'does not parse')) !== canonical) bugs.push(`lines ${i + 1}-${j + 1}`);
        }
      }
      assert.deepEqual(bugs.slice(0, 5), []);
    });
  }

  it('Format Selection refuses YAML and Markdown, which the sweep broke', async () => {
    for (const [file, language] of [['sample.yaml', 'yaml'], ['sample.md', 'markdown']] as [string, CodeLanguage][]) {
      await assert.rejects(formatLines(fixture('audit', file), language, { tabWidth: 2, useTabs: false }, 1, 2), /not available/);
    }
  });
});
