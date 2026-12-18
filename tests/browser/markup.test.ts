/**
 * HTML and EJS format/minify must not change what the page shows. Each fixture is rendered in a
 * headless Chromium-based browser as written and after every transformation (EJS templates are
 * first rendered with the real ejs package and several data sets). Compared: the visible text
 * (innerText, which includes the spaces between inline elements), the element tree with its
 * attributes, form values, <pre> text, text written by a script, and a full-page screenshot.
 */
import assert from 'assert/strict';
import { readFileSync } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';
import ejs from 'ejs';
import type { Browser, Page } from 'puppeteer-core';
import { formatCode, minifyCode, type CodeFormatOptions } from '../../src/languages';
import type { CommentMode } from '../../src/types';

const root = join(__dirname, '..', '..', '..');
const read = (name: string): string => readFileSync(join(root, 'tests', 'fixtures', 'markup', name), 'utf8');
const WIDTHS = [375, 1280];

// The evaluate() callbacks run in the browser; these declarations keep DOM types out of the Node build.
declare const document: { body: { innerText: string }; querySelectorAll(s: string): ArrayLike<DomElement>; getElementById(id: string): { width: number; height: number; getContext(t: '2d'): Ctx } | null };
interface DomElement { tagName: string; attributes: ArrayLike<{ name: string; value: string }>; value?: string; textContent: string | null; click(): void }
interface Ctx { clearRect(x: number, y: number, w: number, h: number): void; drawImage(i: unknown, x: number, y: number): void; getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } }
declare const Image: new () => { onload: () => void; src: string; width: number; height: number };

interface Snapshot { text: string; tree: string; values: string; pre: string; out: string; clicks: string }

async function snapshot(page: Page, html: string, width: number): Promise<Snapshot> {
  await page.setViewport({ width, height: 900 });
  await page.setContent(html, { waitUntil: 'load' });
  return page.evaluate(() => {
    const all = Array.from(document.querySelectorAll('*'));
    // The minifier drops the spaces in a viewport meta's content (browsers parse both alike) and
    // minifies inline event handlers; those are compared by clicking instead (`clicks` below).
    const value = (el: DomElement, a: { name: string; value: string }): string =>
      a.name.startsWith('on') ? '(handler)' : el.tagName === 'META' && a.name === 'content' ? a.value.replace(/\s+/g, '') : a.value;
    const attrs = (el: DomElement): string => Array.from(el.attributes).map((a) => `${a.name}=${value(el, a)}`).sort().join(' ');
    return {
      text: document.body.innerText,
      tree: all.map((el) => `${el.tagName}[${attrs(el)}]`).join('\n'),
      values: Array.from(document.querySelectorAll('input,select,textarea')).map((el) => el.value ?? '').join('|'),
      pre: Array.from(document.querySelectorAll('pre')).map((el) => el.textContent).join('|'),
      out: Array.from(document.querySelectorAll('#out')).map((el) => el.textContent).join('|'),
      clicks: Array.from(document.querySelectorAll('[onclick]')).map((el) => { el.click(); return el.textContent; }).join('|'),
    };
  });
}

// Runs in the browser: the largest per-channel difference between two screenshots.
async function compareImages(a: string, b: string): Promise<number> {
  const load = (src: string): Promise<InstanceType<typeof Image>> => new Promise((resolve) => { const img = new Image(); img.onload = () => resolve(img); img.src = src; });
  const [ia, ib] = [await load(a), await load(b)];
  if (ia.width !== ib.width || ia.height !== ib.height) return 255;
  const canvas = document.getElementById('c');
  if (!canvas) return 255;
  canvas.width = ia.width;
  canvas.height = ia.height;
  const ctx = canvas.getContext('2d');
  const pixels = (img: unknown): Uint8ClampedArray => { ctx.clearRect(0, 0, ia.width, ia.height); ctx.drawImage(img, 0, 0); return ctx.getImageData(0, 0, ia.width, ia.height).data; };
  const da = pixels(ia);
  const db = pixels(ib);
  let max = 0;
  for (let i = 0; i < da.length; i++) max = Math.max(max, Math.abs(da[i] - db[i]));
  return max;
}

async function pixelDifference(page: Page, htmlA: string, htmlB: string, width: number): Promise<number> {
  const shots: string[] = [];
  for (const html of [htmlA, htmlB]) {
    await page.setViewport({ width, height: 900 });
    await page.setContent(html, { waitUntil: 'load' });
    shots.push('data:image/png;base64,' + Buffer.from(await page.screenshot({ fullPage: true })).toString('base64'));
  }
  await page.setContent('<canvas id="c"></canvas>');
  return page.evaluate(compareImages, shots[0], shots[1]);
}

async function assertSameRendering(page: Page, original: string, changed: string, label: string): Promise<void> {
  for (const width of WIDTHS) {
    const [a, b] = [await snapshot(page, original, width), await snapshot(page, changed, width)];
    assert.deepEqual(b, a, `${label} at ${width}px: the page shows something different`);
    const pixels = await pixelDifference(page, original, changed, width);
    assert.ok(pixels <= 2, `${label} at ${width}px: screenshots differ by up to ${pixels}`);
  }
}

const FORMATS: [string, CodeFormatOptions][] = [
  ['format (2 spaces)', { tabWidth: 2, useTabs: false }],
  ['format (tabs)', { tabWidth: 4, useTabs: true }],
];
const MINIFY: CommentMode[] = ['preserveAll', 'removeAll'];

const DATA = [
  { title: 'Shop & <Co>', dark: false, wide: true, agree: true, note: 'hello', user: { name: 'Ram' }, items: [{ name: 'Apple', active: true, count: 3 }, { name: 'Pear', active: false, count: 0 }] },
  { title: 'Empty', dark: true, wide: false, agree: false, note: '', user: null, items: [] },
];

describe('browser: HTML and EJS render the same after format and minify', function () {
  this.timeout(180000);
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

  for (const name of ['site.html', 'tricky.html']) {
    const source = read(name);
    for (const [label, options] of FORMATS) {
      it(`${name}: ${label}`, async () => {
        const out = await formatCode(source, 'html', options);
        await assertSameRendering(page, source, out, label);
        assert.equal(await formatCode(out, 'html', options), out, 'formatting twice changes nothing');
      });
    }
    for (const comments of MINIFY) {
      it(`${name}: minify (${comments})`, async () => {
        await assertSameRendering(page, source, await minifyCode(source, 'html', comments), `minify ${comments}`);
      });
    }
  }
  const html = read('site.html');

  const template = read('page.ejs');
  const render = (source: string, data: object): string => ejs.render(source, data);
  for (const [label, options] of FORMATS) {
    it(`page.ejs: ${label}, rendered with each data set`, async () => {
      const out = await formatCode(template, 'ejs', options);
      for (const data of DATA) await assertSameRendering(page, render(template, data), render(out, data), label);
      assert.equal(await formatCode(out, 'ejs', options), out, 'formatting twice changes nothing');
    });
  }
  // Minify completes markup, so it refuses a template whose <div> opens in two branches; the minify
  // tests use the same template with that <div> opened once.
  const oneBranch = template.replace(`<% if (wide) { %><div class="wide"><% } else { %><div class="narrow"><% } %>`, `<div class="<%= wide ? 'wide' : 'narrow' %>">`);
  it('page.ejs: minify refuses the template whose <div> opens in two branches', async () => {
    assert.notEqual(oneBranch, template, 'the fixture still has the two-branch <div>');
    await assert.rejects(minifyCode(template, 'ejs', 'removeAll'), /add closing tags/);
  });
  for (const comments of MINIFY) {
    it(`page.ejs: minify (${comments}), rendered with each data set`, async () => {
      const out = await minifyCode(oneBranch, 'ejs', comments);
      for (const data of DATA) await assertSameRendering(page, render(oneBranch, data), render(out, data), `minify ${comments}`);
    });
  }

  it('sanity: a space between glued inline elements is detected', async () => {
    await assert.rejects(assertSameRendering(page, html, html.replace('<b>a</b><i>b</i>', '<b>a</b> <i>b</i>'), 'sanity'), /shows something different/);
  });

  it('sanity: a change in <pre> spacing is detected', async () => {
    await assert.rejects(assertSameRendering(page, html, html.replace('      text   stays', '  text stays'), 'sanity'), /shows something different/);
  });
});
