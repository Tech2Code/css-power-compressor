import assert from 'assert/strict';
import { CssParseError, transform } from '../../src/engine';
import { builtInLayout } from '../../src/formatter/layouts';
import { BUILT_IN_PRESETS, parseCustomPreset } from '../../src/presets';
import { run } from './helpers';

describe('engine', () => {
  it('rejects invalid CSS with a location and never returns output', async () => {
    await assert.rejects(run('.a { color: red;\n.b { x', 'pretty'), (e: unknown) => e instanceof CssParseError && e.line !== undefined);
    await assert.rejects(run('.a { color: red', 'minify', { level: 'advanced' }), CssParseError);
    await assert.rejects(run('}', 'pretty'), (e: unknown) => e instanceof CssParseError && e.line === 1 && e.column === 1);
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

  it('validates custom presets from settings', () => {
    assert.equal(parseCustomPreset({ name: 'x', mode: 'nope', level: 'none' }), undefined);
    assert.equal(parseCustomPreset({ name: '', mode: 'minify', level: 'none' }), undefined);
    assert.equal(parseCustomPreset(null), undefined);
    const ok = parseCustomPreset({ name: 'Mine', mode: 'minify', level: 'standard', overrides: { colorNames: false, bogus: true, calc: 'yes' } });
    assert.deepEqual(ok?.overrides, { colorNames: false });
    assert.equal(ok?.id, 'user:Mine');
  });
});
