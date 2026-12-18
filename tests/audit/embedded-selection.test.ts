/**
 * Selection audit for CSS inside <style> and JavaScript inside <script> of HTML files, in a browser
 * (Edge or Chrome). Every range of whole lines inside such an element goes through the extension's
 * own steps: the whole-statement checks, the CSS engine (Production, Pretty, Structured) or
 * Prettier/terser, and the selection's indentation (as adaptOutput). The page must keep every
 * computed style of every element, its text, and what its script writes into #out.
 */
import assert from 'assert/strict';
import { readFileSync } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';
import type { Browser, Page } from 'puppeteer-core';
import { assertWholeCssStatements, transform } from '../../src/engine';
import { builtInLayout } from '../../src/formatter/layouts';
import { assertWholeStatements, formatCode, minifyCode } from '../../src/languages';
import { embeddedElementHolding } from '../../src/languages/text';

const root = join(__dirname, '..', '..', '..');
const read = (...path: string[]): string => readFileSync(join(root, 'tests', 'fixtures', ...path), 'utf8').replace(/\r\n/g, '\n');

// The evaluate() callback runs in the browser.
declare const document: { body: { innerText: string } | null; querySelectorAll(s: string): ArrayLike<unknown>; getElementById(id: string): { textContent: string | null } | null };
declare function getComputedStyle(el: unknown): { length: number; [i: number]: string; getPropertyValue(p: string): string };

async function snapshot(page: Page, html: string): Promise<string> {
  let all = '';
  for (const width of [375, 1280]) {
    await page.setViewport({ width, height: 900 });
    await page.setContent(html, { waitUntil: 'load' });
    all += await page.evaluate(() => {
      const styles: string[] = [];
      Array.from(document.querySelectorAll('body *')).forEach((el, i) => {
        const cs = getComputedStyle(el);
        for (let k = 0; k < cs.length; k++) if (!/^(animation|transition)/.test(cs[k])) styles.push(`${i}|${cs[k]}=${cs.getPropertyValue(cs[k])}`);
      });
      return JSON.stringify({ text: document.body?.innerText ?? '', out: document.getElementById('out')?.textContent, styles });
    });
  }
  return all;
}

/** As adaptOutput for a whole-line selection: no trailing newline, the first line's indentation on every line. */
const place = (output: string, indent: string): string => output.replace(/\n+$/, '').split('\n').map((l) => (l ? indent + l : l)).join('\n');

describe('audit: CSS in <style> and JavaScript in <script>, selected in an HTML file', function () {
  this.timeout(30 * 60 * 1000);
  let browser: Browser | undefined;
  let page: Page;

  before(async () => {
    const { findBrowser } = (await import(pathToFileURL(join(root, 'scripts', 'browser.mjs')).href)) as { findBrowser(): string };
    const puppeteer = (await import('puppeteer-core')).default;
    browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true });
    page = await browser.newPage();
  });

  after(async () => {
    await browser?.close();
  });

  for (const file of [['markup', 'site.html'], ['markup', 'tricky.html'], ['workspace', 'embedded.html']]) {
    it(`${file.join('/')}: every selection inside <style> and <script> keeps the page`, async () => {
      const doc = read(...file);
      const expected = await snapshot(page, doc);
      const lines = doc.split('\n');
      const starts = [0];
      for (const l of lines.slice(0, -1)) starts.push(starts[starts.length - 1] + l.length + 1);
      const bugs: string[] = [];
      let accepted = 0;
      for (let i = 0; i < lines.length; i++) {
        for (let j = i; j < lines.length; j++) {
          const [s, e] = [starts[i], starts[j] + lines[j].length];
          const element = embeddedElementHolding(doc, s, e, false);
          if (!element || !doc.slice(s, e).trim()) continue;
          const part = doc.slice(s, e);
          const indent = /^[ \t]*/.exec(lines[i])?.[0] ?? '';
          const runs: [string, () => Promise<string>][] =
            element.kind === 'css'
              ? (['minify', 'pretty', 'structured'] as const).map((mode) => [mode, async () => (await transform(part, { layout: builtInLayout(mode), level: mode === 'minify' ? 'advanced' : 'none', comments: 'preserveImportant', browserslist: 'defaults' })).output])
              : [['format', () => formatCode(part, 'javascript', { tabWidth: 2, useTabs: false })], ['minify', () => minifyCode(part, 'javascript', 'removeAll')]];
          for (const [label, run] of runs) {
            let whole: string;
            try {
              if (element.kind === 'css') assertWholeCssStatements(doc, s, e, element.from, element.to);
              else await assertWholeStatements(doc.slice(element.from, element.to), s - element.from, e - element.from);
              const output = await run();
              // A multi-line template literal stays at column 0, as in embeddedJsEdit.
              whole = doc.slice(0, s) + place(output, /`[^`]*\n/.test(output) ? '' : indent) + doc.slice(e);
            } catch {
              continue; // refused: the file is left as it was
            }
            accepted++;
            if ((await snapshot(page, whole)) !== expected) bugs.push(`${element.kind} ${label} lines ${i + 1}-${j + 1}`);
          }
        }
      }
      assert.ok(accepted > 0, "no selection was accepted");
      assert.deepEqual(bugs.slice(0, 5), []);
    });
  }
});
