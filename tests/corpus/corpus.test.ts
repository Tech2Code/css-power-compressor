/**
 * Corpus matrix over `corpusCases()`. Format (and minify) must return a string, never throw on valid input,
 * be idempotent, keep Unicode and never leave a BOM past position 0; CSS must keep its comments.
 */
import assert from 'assert/strict';
import { transform } from '../../src/engine';
import { builtInLayout } from '../../src/formatter/layouts';
import { formatCode, LANGUAGES, minifyCode, toLf, type CodeFormatOptions } from '../../src/languages';
import { corpusCases, FILES, read, UNICODE_LITERAL, type CorpusCase, type CorpusLanguage } from './cases';

const opts: CodeFormatOptions = { tabWidth: 2, useTabs: false };

const format = (text: string, lang: CorpusLanguage, mode: 'pretty' | 'minify' = 'pretty'): Promise<string> =>
  lang === 'css'
    ? transform(text, { layout: builtInLayout(mode), level: 'none', comments: 'preserveAll', browserslist: 'defaults' }).then((r) => r.output)
    : formatCode(text, lang, opts);

/** The output, or the Error thrown (only for cases that may be refused). Anything else fails the test. */
async function attempt(c: CorpusCase, mode?: 'pretty' | 'minify', text = c.text): Promise<string | Error> {
  let r: unknown;
  try {
    r = await format(text, c.language, mode);
  } catch (e) {
    if (!(e instanceof Error)) assert.fail(`format threw a non-Error: ${String(e)}`);
    if (!c.mayRefuse) throw e;
    return e;
  }
  assert.equal(typeof r, 'string', 'format returned a non-string');
  const out = r as string;
  assert.equal(out.indexOf('\uFEFF', 1), -1, 'BOM left inside the output');
  if (c.unicode) assert.ok(out.includes(UNICODE_LITERAL), 'Unicode text did not survive');
  return out;
}

async function checkIdempotent(c: CorpusCase, mode?: 'pretty' | 'minify'): Promise<void> {
  const once = await attempt(c, mode);
  if (once instanceof Error) return; // truncated input only
  const twice = await attempt({ ...c, mayRefuse: false }, mode, once);
  assert.equal(twice, once, 'format(format(x)) !== format(x)');
}

const comments = (css: string): string[] => (css.match(/\/\*[\s\S]*?\*\//g) ?? []).map((s) => s.replace(/\r\n/g, '\n'));

/** Per-case limit: a hang fails fast and names the case instead of waiting for the 600 s suite timeout. */
const CASE_TIMEOUT = 120000;
/** The 1 MB cases (JSON measured at ~70 s per pass) get more. */
const timeoutFor = (c: CorpusCase): number => (c.name.endsWith('1 MB') ? 400000 : CASE_TIMEOUT);

describe('corpus matrix', function () {
  this.timeout(600000);
  const cases = corpusCases();

  for (const c of cases) {
    describe(c.name, () => {
      const modes: ('pretty' | 'minify')[] = c.language === 'css' ? ['pretty', 'minify'] : ['pretty'];
      for (const mode of modes) {
        it(`formats idempotently${c.language === 'css' ? ` (${mode})` : ''}`, function () {
          this.timeout(timeoutFor(c));
          return checkIdempotent(c, mode);
        });
        if (c.lfTwin !== undefined) {
          const lf = c.lfTwin;
          it(`CRLF input gives the same output as LF input${c.language === 'css' ? ` (${mode})` : ''}`, async function () {
            this.timeout(CASE_TIMEOUT);
            const [a, b] = await Promise.all([attempt(c, mode), attempt(c, mode, lf)]);
            if (a instanceof Error || b instanceof Error) return; // truncated input may be refused
            assert.equal(toLf(a), toLf(b), 'CRLF and LF inputs formatted differently');
          });
        }
      }
      if (c.language === 'css') {
        it('keeps every comment (level none, preserveAll)', async function () {
          this.timeout(CASE_TIMEOUT);
          const r = await attempt(c, 'pretty');
          if (r instanceof Error) return;
          for (const m of comments(c.text)) assert.ok(r.replace(/\r\n/g, '\n').includes(m), `lost comment ${m.slice(0, 60)}`);
        });
      }
      if (c.mayRefuse) {
        it('throws, or returns non-empty output, never an empty string', async function () {
          this.timeout(CASE_TIMEOUT);
          // Re-parsing is not available cheaply for every language, so only "throws or non-empty" is asserted.
          const r = await attempt(c);
          if (!(r instanceof Error)) assert.ok(r.length > 0, 'returned an empty string for non-empty input');
        });
      }
    });
  }

  // Minified form of the large file, where a minifier exists, goes back through format.
  for (const lang of Object.keys(FILES) as CorpusLanguage[]) {
    if (lang !== 'css' && !LANGUAGES[lang].minify) continue;
    it(`${lang}: minified large file formats idempotently`, async function () {
      this.timeout(CASE_TIMEOUT);
      const large = read('playground', 'large', FILES[lang].large);
      const min = lang === 'css' ? await format(large, 'css', 'minify') : await minifyCode(large, lang, 'preserveAll');
      assert.equal(typeof min, 'string');
      await checkIdempotent({ name: '', language: lang, text: min, mayRefuse: false, unicode: false });
    });
  }
});
