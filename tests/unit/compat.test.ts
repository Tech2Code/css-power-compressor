import assert from 'assert/strict';
import { readFileSync } from 'fs';
import { join } from 'path';
import postcss from 'postcss';
import { fixture, run } from './helpers';

const MODES = ['minify', 'oneRulePerLine', 'structured', 'pretty'] as const;
const LEVELS = ['none', 'conservative', 'standard', 'advanced', 'aggressive'] as const;

/** Tokens that must survive every safe mode/level combination of tests/fixtures/modern.css. */
const MUST_KEEP = [
  '@charset', 'Example Library', '@import', '@layer reset', '@property --angle', '@font-face', 'data:font/woff;base64,AAAA',
  'var(--brandColor', 'clamp(', 'min(', 'max(', 'color-mix(', 'calc(', 'inset-inline-start', 'margin-block', 'dvh', 'svh', 'lh',
  '→ ünïcødé ✓', "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg'></svg>", '!important', '*zoom', '_height',
  'progid:DXImageTransform', '.\\31 23', '.a\\+b', '"a > b, c"', '@container sidebar', '@supports not', '@scope (.card) to (.content)',
  '@keyframes spin', '&:hover', '@media print', '@page :first', '--json', '--empty',
];

describe('manifest', () => {
  it('ignores workspace comment patterns and browserslist in Restricted Mode', () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'package.json'), 'utf8')) as { capabilities: { untrustedWorkspaces: { restrictedConfigurations?: string[] } } };
    assert.deepEqual(pkg.capabilities.untrustedWorkspaces.restrictedConfigurations, ['cssPowerCompressor.comments.preservePatterns', 'cssPowerCompressor.browserslist']);
  });
});

describe('compatibility: modern CSS fixture', () => {
  const css = fixture('modern.css');

  for (const level of LEVELS) {
    for (const mode of MODES) {
      it(`${mode} × ${level}: parses, keeps modern syntax, is idempotent`, async () => {
        const out = await run(css, mode, { level });
        assert.doesNotThrow(() => postcss.parse(out));
        if (level !== 'aggressive') {
          // Whitespace-insensitive check: compare with spaces removed outside the fixture's own tokens.
          const squashed = out.replace(/\s+/g, '');
          for (const token of MUST_KEEP) assert.ok(out.includes(token) || squashed.includes(token.replace(/\s+/g, '')), `missing ${token}`);
        }
        assert.equal(await run(out, mode, { level }), out, 'second run changes nothing');
      });
    }
  }

  it('format-only modes keep every declaration in order', async () => {
    const decls = (text: string): string[] => {
      const list: string[] = [];
      postcss.parse(text).walkDecls((d) => {
        list.push(`${d.prop}:${d.value.replace(/\s+/g, ' ').trim()}${d.important ? '!' : ''}`);
      });
      return list;
    };
    const expected = decls(css);
    for (const mode of MODES) assert.deepEqual(decls(await run(css, mode)), expected, mode);
  });

  it('regression: formatting scales linearly with the number of rules', async function () {
    this.timeout(60000);
    // A per-node array copy once made pretty/structured O(n²): 5 MB took 4× longer than minify.
    const rules = (n: number): string => Array.from({ length: n }, (_, i) => `.r${i}{color:red}`).join('');
    const time = async (css: string): Promise<number> => {
      const started = process.hrtime.bigint();
      await run(css, 'pretty');
      return Number(process.hrtime.bigint() - started);
    };
    await time(rules(2000)); // warm up
    const small = await time(rules(20000));
    const large = await time(rules(80000));
    assert.ok(large / small < 9, `4× input took ${(large / small).toFixed(1)}× longer`);
  });

  it('handles a large stylesheet within a reasonable time', async function () {
    this.timeout(60000);
    const big = css.repeat(400); // ~1 MB
    const started = Date.now();
    const out = await run(big, 'minify', { level: 'advanced' });
    assert.ok(out.length > 0);
    assert.ok(Date.now() - started < 30000, `took ${Date.now() - started} ms`);
  });
});
