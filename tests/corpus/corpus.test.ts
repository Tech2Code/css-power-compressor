/**
 * Corpus matrix: every language × (fixture, empty, tiny, large, 1 MB, minified, CRLF, BOM + Unicode,
 * truncated). Format must return a string or throw an Error, be idempotent, and CSS must keep its comments.
 * `corpusCases()` is the input set later tasks extend with their own assertions.
 */
import assert from 'assert/strict';
import { readFileSync } from 'fs';
import { join } from 'path';
import { transform } from '../../src/engine';
import { builtInLayout } from '../../src/formatter/layouts';
import { formatCode, LANGUAGES, minifyCode, type CodeFormatOptions, type CodeLanguage } from '../../src/languages';

export type CorpusLanguage = CodeLanguage | 'css';
export interface CorpusCase { name: string; language: CorpusLanguage; text: string }

const root = join(__dirname, '..', '..', '..');
const read = (...p: string[]): string => readFileSync(join(root, ...p), 'utf8');
const opts: CodeFormatOptions = { tabWidth: 2, useTabs: false };
const MB = 1024 * 1024;
const REPEAT: readonly CorpusLanguage[] = ['css', 'javascript', 'json', 'html'];

/** Playground file and fixtures per language. */
const FILES: Record<CorpusLanguage, { large: string; fixtures: string[] }> = {
  css: { large: 'large.css', fixtures: ['modern.css', 'site.css'] },
  scss: { large: 'large.scss', fixtures: [] },
  less: { large: 'large.less', fixtures: [] },
  javascript: { large: 'large.js', fixtures: [] },
  javascriptreact: { large: 'large.jsx', fixtures: [] },
  typescript: { large: 'large.ts', fixtures: [] },
  typescriptreact: { large: 'large.tsx', fixtures: [] },
  json: { large: 'large.json', fixtures: [] },
  jsonc: { large: 'large.jsonc', fixtures: [] },
  yaml: { large: 'large.yaml', fixtures: [] },
  markdown: { large: 'large.md', fixtures: [] },
  html: { large: 'large.html', fixtures: ['page.html', 'markup/site.html', 'markup/tricky.html'] },
  ejs: { large: 'large.ejs', fixtures: ['markup/page.ejs'] },
};

const TINY: Record<CorpusLanguage, string> = {
  css: 'a{color:red;margin:0 0 0 0}/* c */',
  scss: '$c:red;.a{color:$c;&:hover{color:blue}}',
  less: '@c:red;.a{color:@c;.b{color:blue}}',
  javascript: 'const a={b:1};function f(x){return x+1}',
  javascriptreact: 'const A=()=><div className="x">{a}</div>',
  typescript: 'interface A{b:number}const a:A={b:1}',
  typescriptreact: 'const A=(p:{a:string})=><b>{p.a}</b>',
  json: '{"a":[1,2,{"b":null}]}',
  jsonc: '{/* c */"a":1,// d\n"b":[1,2]}',
  yaml: 'a:   1\nb:\n    - x\n    - y',
  markdown: '# T\n\n*  a\n*  b\n\ntext   here',
  html: '<div><p>hi</p><!-- c --></div>',
  ejs: '<ul><% items.forEach(function(i){ %><li><%= i %></li><% }) %></ul>',
};

const UNICODE = '"héllo 😀 مرحبا"';
const withUnicode = (lang: CorpusLanguage, text: string): string => {
  switch (lang) {
    case 'css': case 'scss': case 'less': return `\uFEFF/* ${UNICODE} */\n${text}`;
    case 'json': return `\uFEFF${text.replace(/^(\s*[[{])/, `$1${/^\s*\{/.test(text) ? `"u":${UNICODE},` : `${UNICODE},`}`)}`;
    case 'jsonc': return `\uFEFF// ${UNICODE}\n${text}`;
    case 'yaml': return `\uFEFF# ${UNICODE}\n${text}`;
    case 'markdown': return `\uFEFF${UNICODE}\n\n${text}`;
    case 'html': case 'ejs': return `\uFEFF<!-- ${UNICODE} -->\n${text}`;
    default: return `\uFEFF// ${UNICODE}\n${text}`;
  }
};

/** Repeated to at least 1 MB. JSON becomes an array of copies so it stays valid. */
const repeated = (lang: CorpusLanguage, text: string): string => {
  const n = Math.ceil(MB / Math.max(text.length, 1));
  return lang === 'json' ? `[${Array(n).fill(text).join(',')}]` : Array(n).fill(text).join('\n');
};

/** Every non-derived-by-minify input. The minified variants are built inside the tests (minify is async). */
export function corpusCases(): CorpusCase[] {
  const out: CorpusCase[] = [];
  for (const [lang, f] of Object.entries(FILES) as [CorpusLanguage, (typeof FILES)[CorpusLanguage]][]) {
    const large = read('playground', 'large', f.large);
    const sources: [string, string][] = [
      ...f.fixtures.map((x): [string, string] => [`fixture ${x}`, read('tests', 'fixtures', x)]),
      ['empty', ''], ['tiny', TINY[lang]], ['large', large],
    ];
    if (lang === 'html') sources.push(['edge', read('playground', 'large', 'edge.html')]);
    if (REPEAT.includes(lang)) sources.push(['1 MB', repeated(lang, large)]);
    for (const [label, text] of [...sources]) {
      if (label === '1 MB' || label === 'empty') continue;
      sources.push([`${label} CRLF`, text.replace(/\r?\n/g, '\r\n')]);
    }
    sources.push(['BOM + unicode', withUnicode(lang, TINY[lang])], ['BOM + unicode large', withUnicode(lang, large)]);
    sources.push(['truncated', large.slice(0, Math.floor(large.length * 0.6))]);
    for (const [label, text] of sources) out.push({ name: `${lang}: ${label}`, language: lang, text });
  }
  return out;
}

const format = (text: string, lang: CorpusLanguage, mode: 'pretty' | 'minify' = 'pretty'): Promise<string> =>
  lang === 'css'
    ? transform(text, { layout: builtInLayout(mode), level: 'none', comments: 'preserveAll', browserslist: 'defaults' }).then((r) => r.output)
    : formatCode(text, lang, opts);

/** Resolves to the output, or to the Error thrown. Anything else fails the test. */
async function attempt(text: string, lang: CorpusLanguage, mode?: 'pretty' | 'minify'): Promise<string | Error> {
  try {
    const r = await format(text, lang, mode);
    assert.equal(typeof r, 'string', 'format returned a non-string');
    return r;
  } catch (e) {
    if (e instanceof Error) return e;
    throw new assert.AssertionError({ message: `format threw a non-Error: ${String(e)}` });
  }
}

async function checkIdempotent(c: CorpusCase, mode?: 'pretty' | 'minify'): Promise<void> {
  const once = await attempt(c.text, c.language, mode);
  if (once instanceof Error) {
    return; // a refusal is allowed; truncated input is checked below
  }
  const twice = await attempt(once, c.language, mode);
  assert.ok(typeof twice === 'string', `second pass threw: ${twice instanceof Error ? twice.message : ''}`);
  assert.ok(twice === once, 'format(format(x)) !== format(x)');
}

const comments = (css: string): string[] => (css.match(/\/\*[\s\S]*?\*\//g) ?? []).map((s) => s.replace(/\r\n/g, '\n'));

describe('corpus matrix', function () {
  this.timeout(600000);
  const cases = corpusCases();

  for (const c of cases) {
    describe(c.name, () => {
      const modes: ('pretty' | 'minify')[] = c.language === 'css' ? ['pretty', 'minify'] : ['pretty'];
      for (const mode of modes) {
        it(`formats idempotently${c.language === 'css' ? ` (${mode})` : ''}`, () => checkIdempotent(c, mode));
      }
      if (c.language === 'css') {
        it('keeps every comment (level none, preserveAll)', async () => {
          const r = await attempt(c.text, 'css');
          if (r instanceof Error) return;
          for (const m of comments(c.text)) assert.ok(r.replace(/\r\n/g, '\n').includes(m), `lost comment ${m.slice(0, 60)}`);
        });
      }
      if (c.name.endsWith('truncated')) {
        it('throws, or returns non-empty output, never an empty string', async () => {
          // Re-parsing is not available cheaply for every language, so only "throws or non-empty" is asserted.
          const r = await attempt(c.text, c.language);
          if (!(r instanceof Error)) assert.ok(r.length > 0, 'returned an empty string for non-empty input');
        });
      }
    });
  }

  // Minified form of the large file, where a minifier exists, goes back through format.
  for (const lang of Object.keys(FILES) as CorpusLanguage[]) {
    if (lang !== 'css' && !LANGUAGES[lang].minify) continue;
    it(`${lang}: minified large file formats idempotently`, async () => {
      const large = read('playground', 'large', FILES[lang].large);
      const min = lang === 'css' ? await format(large, 'css', 'minify') : await minifyCode(large, lang, 'preserveAll');
      assert.equal(typeof min, 'string');
      await checkIdempotent({ name: '', language: lang, text: min });
    });
  }
});
