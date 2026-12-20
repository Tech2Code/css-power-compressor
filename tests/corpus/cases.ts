/**
 * Corpus inputs: every language × (fixture, empty, tiny, large, 1 MB, CRLF, BOM + Unicode, truncated).
 * No mocha suites here, so later tasks can import it without registering the matrix.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import type { CodeLanguage } from '../../src/languages';

export type CorpusLanguage = CodeLanguage | 'css';
export interface CorpusCase {
  name: string;
  language: CorpusLanguage;
  text: string;
  /** Only truncated (malformed) input may be refused with an error. */
  mayRefuse: boolean;
  /** Text holds UNICODE_LITERAL; the output must keep it. */
  unicode: boolean;
  /** For a CRLF copy: the LF original, whose output must equal this one's after LF-normalizing. */
  lfTwin?: string;
}

const root = join(__dirname, '..', '..', '..');
export const read = (...p: string[]): string => readFileSync(join(root, ...p), 'utf8');
const MB = 1024 * 1024;
const REPEAT: readonly CorpusLanguage[] = ['css', 'javascript', 'json', 'html'];

/** Playground file and fixtures per language. */
export const FILES: Record<CorpusLanguage, { large: string; fixtures: string[] }> = {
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
  css: '/* two\n   lines */\na{color:red;margin:0 0 0 0}/* c */',
  scss: '/* two\n   lines */\n$c:red;.a{color:$c;&:hover{color:blue}}',
  less: '/* two\n   lines */\n@c:red;.a{color:@c;.b{color:blue}}',
  javascript: '/* two\n   lines */\nconst a={b:1};function f(x){return x+1}',
  javascriptreact: '/* two\n   lines */\nconst A=()=><div className="x">{a}</div>',
  typescript: '/* two\n   lines */\ninterface A{b:number}const a:A={b:1}',
  typescriptreact: '/* two\n   lines */\nconst A=(p:{a:string})=><b>{p.a}</b>',
  json: '{"a":[1,2,{"b":null}]}',
  jsonc: '/* two\n   lines */\n{/* c */"a":1,// d\n"b":[1,2]}',
  yaml: 'a:   1\nb:\n    - x\n    - y',
  markdown: '# T\n\n*  a\n*  b\n\ntext   here',
  html: '<!-- two\n     lines -->\n<div><p>hi</p><!-- c --></div>',
  ejs: '<!-- two\n     lines -->\n<ul><% items.forEach(function(i){ %><li><%= i %></li><% }) %></ul>',
};

export const UNICODE_LITERAL = 'héllo 😀 مرحبا';
const UNICODE = `"${UNICODE_LITERAL}"`;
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

/** Every input except the minified forms, which need the async minifier and are built in the tests. */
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
    const cut = large.slice(0, Math.floor(large.length * 0.6));
    sources.push(['truncated', cut]);
    const twins = new Map<string, string>();
    for (const [label, text] of [...sources]) {
      if (label === '1 MB' || label === 'empty') continue;
      sources.push([`${label} CRLF`, text.replace(/\r?\n/g, '\r\n')]);
      twins.set(`${label} CRLF`, text.replace(/\r\n?/g, '\n'));
    }
    sources.push(['BOM + unicode', withUnicode(lang, TINY[lang])], ['BOM + unicode large', withUnicode(lang, large)]);
    sources.push(['truncated BOM + unicode', withUnicode(lang, cut)]);
    for (const [label, text] of sources) {
      out.push({ name: `${lang}: ${label}`, language: lang, text, mayRefuse: label.startsWith('truncated'), unicode: label.includes('BOM'), lfTwin: twins.get(label) });
    }
  }
  return out;
}
