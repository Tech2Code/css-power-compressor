/**
 * Selection audit for HTML and EJS, in a browser (Edge or Chrome, as npm run test:browser): every
 * selection of whole lines gets Format Selection and Minify Selection the way the extension applies
 * them, and the rendered page (EJS: rendered with the real ejs package and two data sets) must not
 * change. This sweep found that the HTML minifier completes partial markup (`<p>a` → `<p>a</p>`).
 */
import assert from 'assert/strict';
import { readFileSync } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';
import { render } from 'ejs';
import type { Browser, Page } from 'puppeteer-core';
import { formatLines, minifyCode } from '../../src/languages';
import { indentOutside, preClasses, protectedSpans, tagSignature } from '../../src/languages/text';

const root = join(__dirname, '..', '..', '..');
const read = (name: string): string => readFileSync(join(root, 'tests', 'fixtures', 'markup', name), 'utf8').replace(/\r\n/g, '\n');
const DATA = [
  { title: 'Shop & <Co>', dark: false, wide: true, agree: true, note: 'hello', user: { name: 'Ram' }, items: [{ name: 'Apple', active: true, count: 3 }, { name: 'Pear', active: false, count: 0 }] },
  { title: 'E', dark: true, wide: false, agree: false, note: '', user: null, items: [] },
];

// The evaluate() callback runs in the browser.
declare const document: { body: { innerText: string } | null; querySelectorAll(s: string): ArrayLike<{ tagName: string; attributes: ArrayLike<{ name: string; value: string }>; value?: string; textContent: string | null }>; getElementById(id: string): { textContent: string | null } | null };

async function snapshot(page: Page, html: string): Promise<string> {
  await page.setContent(html, { waitUntil: 'load' });
  return page.evaluate(() =>
    JSON.stringify({
      text: document.body?.innerText ?? '',
      tree: Array.from(document.querySelectorAll('*')).map((e) => `${e.tagName}[${Array.from(e.attributes).map((a) => (a.name.startsWith('on') ? a.name : `${a.name}=${e.tagName === 'META' && a.name === 'content' ? a.value.replace(/\s+/g, '') : a.value}`)).sort().join(' ')}]`).join(','),
      values: Array.from(document.querySelectorAll('input,select,textarea')).map((e) => e.value).join('|'),
      pre: Array.from(document.querySelectorAll('pre')).map((e) => e.textContent).join('|'),
      out: document.getElementById('out')?.textContent,
    }),
  );
}

describe('audit: HTML and EJS selections render the same', function () {
  this.timeout(30 * 60 * 1000);
  let browser: Browser | undefined;
  let page: Page;

  before(async () => {
    const { findBrowser } = (await import(pathToFileURL(join(root, 'scripts', 'browser.mjs')).href)) as { findBrowser(): string };
    const puppeteer = (await import('puppeteer-core')).default;
    browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true });
    page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
  });

  after(async () => {
    await browser?.close();
  });

  for (const name of ['site.html', 'tricky.html', 'page.ejs']) {
    it(`${name}: Format Selection and Minify Selection on every line range`, async () => {
      const ejs = name.endsWith('.ejs');
      const doc = read(name);
      const pages = (t: string): string[] => (ejs ? DATA.map((d) => render(t, d)) : [t]);
      const expected: string[] = [];
      for (const html of pages(doc)) expected.push(await snapshot(page, html));
      const lines = doc.split('\n');
      const starts = [0];
      for (const l of lines.slice(0, -1)) starts.push(starts[starts.length - 1] + l.length + 1);
      const classes = [...preClasses(doc)];
      const spans = protectedSpans(doc, ejs, classes);
      const cuts = (o: number): boolean => spans.some(([s, e]) => o > s && o < e);
      const bugs: string[] = [];
      let accepted = 0;
      for (let i = 0; i < lines.length; i++) {
        for (let j = i; j < lines.length; j++) {
          for (const action of ['format', 'minify']) {
            let whole: string;
            try {
              if (action === 'format') {
                const edit = await formatLines(doc, ejs ? 'ejs' : 'html', { tabWidth: 2, useTabs: false }, i, j);
                if (!edit) continue;
                whole = [...lines.slice(0, edit.from), edit.text, ...lines.slice(edit.to + 1)].join('\n');
              } else {
                // As minifySelection in src/commands/code.ts: boundary check, tag check, edges trimmed, indentation kept outside <pre>/<textarea>.
                const [s, e] = [starts[i], starts[j] + lines[j].length];
                const part = doc.slice(s, e);
                if (!part.trim() || cuts(s) || cuts(e)) continue;
                const raw = await minifyCode(part, ejs ? 'ejs' : 'html', 'preserveAll', classes);
                if (tagSignature(raw, ejs) !== tagSignature(part, ejs)) continue;
                const indent = /^[ \t]*/.exec(lines[i])?.[0] ?? '';
                whole = doc.slice(0, s) + indentOutside(raw.trim(), indent, ejs, classes) + doc.slice(e);
              }
            } catch {
              continue; // refused: the file is left as it was
            }
            accepted++;
            const got: string[] = [];
            try {
              for (const html of pages(whole)) got.push(await snapshot(page, html));
            } catch (error) {
              got.push(String(error));
            }
            if (got.some((g, k) => g !== expected[k])) bugs.push(`${action} lines ${i + 1}-${j + 1}`);
          }
        }
      }
      assert.ok(accepted > 100, `only ${accepted} selections were accepted`);
      assert.deepEqual(bugs.slice(0, 5), []);
    });
  }
});
