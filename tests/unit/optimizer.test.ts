import assert from 'assert/strict';
import { cssnanoConfig, resolveToggles } from '../../src/compressor/optimizer';
import { OPTIMIZER_TOGGLES, type OptimizerToggle } from '../../src/types';
import { run } from './helpers';

const only = (...on: OptimizerToggle[]): Partial<Record<OptimizerToggle, boolean>> =>
  Object.fromEntries(OPTIMIZER_TOGGLES.map((t) => [t, on.includes(t)]));

/** Minify with exactly the given optimizations enabled. */
const min = (css: string, ...on: OptimizerToggle[]): Promise<string> => run(css, 'minify', { level: 'aggressive', overrides: only(...on) });

describe('optimizer: levels and toggles', () => {
  it('level none enables nothing; each level adds to the previous one', () => {
    assert.ok(Object.values(resolveToggles('none', { colorHex: true })).every((v) => !v));
    const levels = ['conservative', 'standard', 'advanced', 'aggressive'] as const;
    for (let i = 1; i < levels.length; i++) {
      const lower = resolveToggles(levels[i - 1]);
      const higher = resolveToggles(levels[i]);
      for (const t of OPTIMIZER_TOGGLES) if (lower[t]) assert.ok(higher[t], `${levels[i]} keeps ${t}`);
    }
  });

  it('only aggressive enables the risky toggles', () => {
    for (const t of ['customProperties', 'unusedAtRules', 'identifiers', 'zindex'] as const) {
      assert.equal(resolveToggles('advanced')[t], false);
      assert.equal(resolveToggles('aggressive')[t], true);
    }
  });

  it('overrides win over level defaults', () => {
    assert.equal(resolveToggles('standard', { colorNames: false }).colorNames, false);
    assert.equal(resolveToggles('conservative', { calc: true }).calc, true);
  });

  it('always passes inline options and never lets cssnano remove comments', () => {
    const config = cssnanoConfig(resolveToggles('advanced'), {});
    assert.ok(config.disable.includes('discardComments'));
    assert.deepEqual(config.browserslist, { query: 'defaults' });
    assert.ok(config.preset);
  });

  it('uses the advanced cssnano preset only when a risky transform needs it', () => {
    assert.notEqual(cssnanoConfig(resolveToggles('advanced'), {}).preset, cssnanoConfig(resolveToggles('aggressive'), {}).preset);
  });
});

describe('optimizer: each optimization alone', () => {
  it('colors: hex, names, rgb', async () => {
    assert.equal(await min('.a{color:#ff0000}', 'colorHex', 'colorNames', 'colorRgb', 'colorHsl'), '.a{color:red}');
    assert.equal(await min('.a{color:#ff0000}', 'colorHex'), '.a{color:#f00}');
    assert.equal(await min('.a{color:rgb(255, 255, 255)}', 'colorHex'), '.a{color:#fff}');
    assert.equal(await min('.a{color:#aabbcc}', 'colorNames'), '.a{color:#aabbcc}');
  });

  it('colors off leaves colors alone', async () => {
    assert.equal(await min('.a{color:#FF0000}', 'whitespace'), '.a{color:#FF0000}');
  });

  it('numbers, zeros and units', async () => {
    assert.equal(await min('.a{opacity:0.50;transition:opacity 500ms}', 'numbersAndUnits'), '.a{opacity:.5;transition:opacity .5s}');
  });

  it('quotes and urls', async () => {
    assert.equal(await min(".a{content:'x'}", 'quotes'), '.a{content:"x"}');
    assert.equal(await min('.a{background:url("a.png")}', 'urls'), '.a{background:url(a.png)}');
  });

  it('fonts', async () => {
    assert.equal(await min('.a{font-weight:bold}', 'fonts'), '.a{font-weight:700}');
  });

  it('calc', async () => {
    assert.match(await min('.a{width:calc(10px + 20px)}', 'calc'), /^\.a\{width:(calc\()?30px\)?\}$/);
    assert.equal(await min('.a{width:calc(100% - 20px)}', 'calc'), '.a{width:calc(100% - 20px)}');
  });

  it('duplicates and shorthands', async () => {
    assert.equal(await min('.a{margin-top:1px;margin-right:1px;margin-bottom:1px;margin-left:1px}', 'duplicatesAndShorthands'), '.a{margin:1px}');
    assert.equal(await min('.a{color:red;color:red}', 'duplicatesAndShorthands'), '.a{color:red}');
  });

  it('rule merging is separate from duplicate removal', async () => {
    const css = '.a{color:red}.a{top:0}';
    assert.equal(await min(css, 'duplicatesAndShorthands'), '.a{color:red}.a{top:0}');
    assert.equal(await min(css, 'duplicatesAndShorthands', 'mergeRules'), '.a{color:red;top:0}');
  });

  it('empty rules', async () => {
    assert.equal(await min('.a{}.b{color:red}@media print{}', 'emptyRules'), '.b{color:red}');
    assert.equal(await min('.a{}', 'whitespace'), '.a{}');
  });

  it('at-rule parameters', async () => {
    assert.equal(await min('@media screen and (max-width : 100px){.a{x:1}}', 'atRuleParams'), '@media screen and (max-width:100px){.a{x:1}}');
  });

  it('custom properties are preserved unless the risky toggle is on', async () => {
    assert.equal(await min(':root{--c:#ffffff;--d:0.50}', 'colorHex', 'numbersAndUnits'), ':root{--c:#ffffff;--d:0.50}');
    assert.equal(await min(':root{--c:#ffffff}', 'colorHex', 'customProperties'), ':root{--c:#fff}');
  });

  it('risky: identifiers and z-index', async () => {
    assert.equal(await min('@keyframes spin{to{opacity:0}}.a{animation:spin 1s;z-index:100}', 'identifiers'), '@keyframes a{to{opacity:0}}.a{animation:a 1s;z-index:100}');
    assert.equal(await min('.a{z-index:100}.b{z-index:200}', 'zindex'), '.a{z-index:1}.b{z-index:2}');
  });

  it('risky: unused at-rules', async () => {
    assert.equal(await min('@keyframes unused{to{opacity:0}}.a{color:red}', 'unusedAtRules'), '.a{color:red}');
  });
});

describe('optimizer: safety', () => {
  it('advanced keeps cascade order of conflicting rules', async () => {
    const out = await run('.a{color:red}.b{color:blue}.a{color:green}', 'minify', { level: 'advanced' });
    assert.ok(out.indexOf('green') > out.indexOf('blue'), out);
  });

  it('advanced keeps !important and specificity', async () => {
    const out = await run('#x .a{color:red!important}.a{color:blue}', 'minify', { level: 'advanced' });
    assert.equal(out, '#x .a{color:red!important}.a{color:blue}');
  });

  it('advanced keeps modern functions', async () => {
    const css = '.a{width:clamp(1px,2vw,3px);height:min(1dvh,2px);top:max(1svh,2px);color:color-mix(in srgb,red 40%,blue);padding:calc(var(--g)*2)}';
    const out = await run(css, 'minify', { level: 'advanced' });
    for (const token of ['clamp(', 'min(', 'max(', 'color-mix(', 'var(--g)', 'dvh', 'svh']) assert.ok(out.includes(token), `${token} in ${out}`);
  });
});

describe('comments', () => {
  const css = '/*! license */\n/* normal */\n/* @license MIT */\n.a{color:red/* in value */}\n@media print{/* inside at-rule */.b{x:1}}\n/* Section: Header */\n.c{y:2}';

  it('preserveAll keeps every comment, with any optimization level', async () => {
    for (const level of ['none', 'advanced'] as const) {
      const out = await run(css, 'minify', { level });
      for (const c of ['license', 'normal', '@license MIT', 'inside at-rule', 'Section']) assert.ok(out.includes(c), `${level}: ${c}`);
    }
  });

  it('preserveImportant keeps /*! */, @license and pattern matches only', async () => {
    const out = await run(css, 'minify', { level: 'advanced', comments: 'preserveImportant', patterns: ['^Section:'] });
    assert.equal(out, '/*! license *//* @license MIT */.a{color:red}@media print{.b{x:1}}/* Section: Header */.c{y:2}');
  });

  it('removeAll removes everything, license comments included', async () => {
    assert.equal(await run(css, 'minify', { comments: 'removeAll' }), '.a{color:red}@media print{.b{x:1}}.c{y:2}');
  });
});
