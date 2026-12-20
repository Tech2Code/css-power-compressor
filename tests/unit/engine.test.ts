import assert from 'assert/strict';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ParseError, assertSameLayoutTokens, assertWholeCssStatements, transform } from '../../src/engine';
import { builtInLayout } from '../../src/formatter/layouts';
import { BUILT_IN_PRESETS, CUSTOM_FORMAT, parseCustomPreset } from '../../src/presets';
import { run } from './helpers';

// A CommonJS require: an `import *` namespace is a copy, and the test must replace the function the engine calls.
const printer = require('../../src/formatter/printer') as { print: (...args: unknown[]) => string }; // eslint-disable-line @typescript-eslint/no-require-imports

describe('engine', () => {
  it('rejects invalid CSS with a location and never returns output', async () => {
    await assert.rejects(run('.a { color: red;\n.b { x', 'pretty'), (e: unknown) => e instanceof ParseError && e.line !== undefined);
    await assert.rejects(run('.a { color: red', 'minify', { level: 'advanced' }), ParseError);
    await assert.rejects(run('}', 'pretty'), (e: unknown) => e instanceof ParseError && e.line === 1 && e.column === 1);
  });

  it('refuses a rule without a selector instead of deleting it (regression: a selection that started after `.poem`)', async () => {
    const fragment = ' {\n  white-space: pre-line;\n  color: #333;\n}\n\n.code-like {\n  white-space: pre-wrap;\n}';
    await assert.rejects(run(fragment, 'minify', { level: 'advanced' }), (e: unknown) => e instanceof ParseError && /no selector/.test(e.message) && e.line === 1);
  });

  describe('a CSS selection must be whole rules or declarations (assertWholeCssStatements)', () => {
    const css = 'body { margin: 0; }\n\n.poem {\n  white-space: pre-line;\n  color: #333;\n}\n.g {\n  grid-template-areas:\n    "h h"\n    "m s";\n}\n/* note */';
    const at = (text: string): number => css.indexOf(text);
    const ok = (s: number, e: number): void => assertWholeCssStatements(css, s, e);
    it('accepts whole rules, declarations, a last declaration without `;`, and comments around them', () => {
      ok(at('.poem'), at('}\n.g') + 1);
      ok(at('white-space'), at('#333;') + 5);
      ok(at('color'), at('#333') + 4);
      ok(at('.g'), css.length);
      ok(at('\n\n.poem'), at('}\n.g') + 1);
    });
    it('refuses a start after the selector (the .poem case), inside a selector, or an end inside a value', () => {
      for (const [s, e] of [[at(' {\n  white'), at('}\n.g') + 1], [at('oem'), at('}\n.g') + 1], [at('grid'), at('areas:') + 6], [at('grid'), at('"h h"') + 5]]) {
        assert.throws(() => ok(s, e), ParseError, css.slice(s, e));
      }
    });
    it('measures within the bounds of a <style> element', () => {
      const html = '<style>.a{x:1}</style>';
      assertWholeCssStatements(html, 7, 14, 7, 14);
    });
  });

  it('keeps custom property values as written below Aggressive (regression: Bulma `--x: calc(0.75em - 1px)` became `calc(.75em - 1px)`)', async () => {
    const css = ':root{--x:calc(0.75em - 1px);--c:#ffffff;--e: ;--imp:1px!important}.a{padding:calc(0.75em - 1px);color:#ffffff}';
    for (const level of ['conservative', 'standard', 'advanced'] as const) {
      const out = await run(css, 'minify', { level });
      assert.match(out, /--x:calc\(0\.75em - 1px\);--c:#ffffff;--e: ;--imp:1px!important/, level);
    }
    assert.match(await run(css, 'minify', { level: 'advanced' }), /padding:calc\(\.75em - 1px\);color:#fff/, 'other values are still optimized');
    assert.match(await run(css, 'minify', { level: 'aggressive' }), /--x:calc\(\.75em - 1px\);--c:#fff/, 'Aggressive optimizes them, as documented');
  });

  it('a comment inside a value obeys the comment mode and a second run changes nothing (regression: Bootstrap `content: var(--d, "/") /* rtl */`)', async () => {
    const css = '.a::before{content:var(--d, "/") /* rtl: x */;margin:0 /* c */ 1px}.b /* s */ , .c{color:red}';
    for (const comments of ['preserveImportant', 'removeAll'] as const) {
      for (const level of ['none', 'conservative', 'advanced'] as const) {
        const out = await run(css, 'minify', { level, comments });
        assert.doesNotMatch(out, /\/\*/, `${comments} ${level}: ${out}`);
        assert.equal(await run(out, 'minify', { level, comments }), out, `${comments} ${level} is stable`);
      }
    }
    assert.match(await run(css, 'minify', { level: 'conservative', comments: 'preserveAll' }), /\/\* rtl: x \*\//);
  });

  it('reports byte sizes in UTF-8', async () => {
    const r = await transform('.a { content: "é" }', { layout: builtInLayout('minify'), level: 'none', comments: 'preserveAll' });
    assert.equal(r.output, '.a{content:"é"}');
    assert.equal(r.originalBytes, 20);
    assert.equal(r.outputBytes, 16);
  });

  it('warns about invalid comment patterns instead of failing', async () => {
    const r = await transform('/* a */.a{x:1}', { layout: builtInLayout('minify'), level: 'none', comments: 'preserveImportant', preserveCommentPatterns: ['(unclosed'] });
    assert.equal(r.output, '.a{x:1}');
    assert.equal(r.warnings.length, 1);
  });

  it('handles CRLF input', async () => {
    assert.equal(await run('.a {\r\n  x: 1;\r\n}\r\n', 'oneRulePerLine'), '.a { x: 1; }\n');
  });

  it('formatting is lossless: minify(pretty(x)) === minify(x) for every mode', async () => {
    const css = '.a>.b,.c{color:red;margin:0 auto}@media (min-width:1px){.d{x:1}@supports (display:grid){.e{y:2}}}/*c*/';
    const reference = await run(css, 'minify');
    for (const mode of ['oneRulePerLine', 'structured', 'pretty'] as const) {
      assert.equal(await run(await run(css, mode), 'minify'), reference, mode);
    }
  });

  it('lists Production CSS first among the built-in presets', () => {
    assert.equal(BUILT_IN_PRESETS[0].id, 'production');
  });

  it('every format-only built-in preset keeps comments', () => {
    const formatOnly = BUILT_IN_PRESETS.filter((p) => p.level === 'none' && p.id !== 'custom');
    assert.ok(formatOnly.length > 0);
    for (const p of formatOnly) assert.equal(p.comments, 'preserveAll', p.id);
  });

  it('the Custom Formatting action (command and menu) keeps comments', () => {
    assert.equal(CUSTOM_FORMAT.comments, 'preserveAll');
  });

  it('validates custom presets from settings', () => {
    assert.equal(parseCustomPreset({ name: 'x', mode: 'nope', level: 'none' }), undefined);
    assert.equal(parseCustomPreset({ name: '', mode: 'minify', level: 'none' }), undefined);
    assert.equal(parseCustomPreset(null), undefined);
    const ok = parseCustomPreset({ name: 'Mine', mode: 'minify', level: 'standard', overrides: { colorNames: false, bogus: true, calc: 'yes' } });
    assert.deepEqual(ok?.overrides, { colorNames: false });
    assert.equal(ok?.id, 'user:Mine');
  });

  it('refuses a format that changed more than whitespace', () => {
    assert.throws(() => assertSameLayoutTokens('a{x:1;y:2}', 'a{x:1}'), /Safety check failed/);
    assert.doesNotThrow(() => assertSameLayoutTokens('a{x:1;y:2}', 'a {\n  x: 1;\n  y: 2\n}'));
  });

  describe('the format-only guard (assertSameLayoutTokens, transform level none)', () => {
    const refused = (a: string, b: string): void => assert.throws(() => assertSameLayoutTokens(a, b), /Safety check failed: formatting would change more than whitespace/);
    const o = (level: 'none' | 'standard') => ({ layout: builtInLayout('pretty'), level, comments: 'preserveAll' as const, browserslist: 'defaults' });
    it('refuses a dropped, duplicated or reordered comment', () => {
      refused('/* a */ x{y:1} /* b */', 'x{y:1} /* b */');
      refused('/* a */ x{y:1}', '/* a */ /* a */ x{y:1}');
      refused('/* a */ x{y:1} /* b */', '/* b */ x{y:1} /* a */');
    });
    it('refuses a changed value, a changed string and reordered declarations', () => {
      refused('a{x:1}', 'a{x:2}');
      refused('a{content:"x"}', 'a{content:"y"}');
      refused('a{x:1;y:2}', 'a{y:2;x:1}');
    });
    it('accepts a BOM on the input and whitespace changes', () => {
      assert.doesNotThrow(() => assertSameLayoutTokens('\uFEFFa{x:1}', 'a {\n  x: 1;\n}\n'));
    });
    it('transform level none runs the guard: a legit run passes, a tampered printer output is refused', async () => {
      const css = '/* c */ a{x:1;y:2}';
      assert.match((await transform(css, o('none'))).output, /x: 1;/);
      const real = printer.print;
      printer.print = (...args: unknown[]) => real(...args).replace('y: 2', 'y: 3');
      try {
        await assert.rejects(transform(css, o('none')), /Safety check failed/);
        await transform(css, o('standard')); // not guarded: it optimizes
      } finally {
        printer.print = real;
      }
    });
    it('level standard does not run the guard: an optimized output with other tokens is not refused', async () => {
      const r = await transform('a{margin:0px 0px 0px 0px}', { ...o('standard'), layout: builtInLayout('minify') });
      assert.match(r.output, /margin:0/);
    });
  });

  it('the custom-format preset is the shared CUSTOM_FORMAT constant, never an inline literal', () => {
    const src = readFileSync(join(__dirname, '..', '..', '..', 'src', 'extension.ts'), 'utf8');
    assert.doesNotMatch(src, /mode:\s*'custom',\s*level:\s*'none'/);
    assert.ok((src.match(/\bCUSTOM_FORMAT\b/g) ?? []).length >= 3, 'the import, the customFormat command and the menu item');
  });
});
