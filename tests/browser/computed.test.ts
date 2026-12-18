/**
 * Renders tests/fixtures/page.html in a headless Chromium-based browser (Edge or Chrome)
 * with the original stylesheet and with each transformed version, and compares the
 * computed style of every element and ::before/::after at a mobile and a desktop width.
 */
import assert from 'assert/strict';
import { readFileSync } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';
import type { Browser, Page } from 'puppeteer-core';
import { fixture, run } from '../unit/helpers';
import type { OptimizationLevel } from '../../src/types';

const root = join(__dirname, '..', '..', '..');
const html = readFileSync(join(root, 'tests', 'fixtures', 'page.html'), 'utf8');
const WIDTHS = [375, 1280];

// The evaluate() callback runs in the browser. These module-local declarations keep DOM types out of the Node build.
declare const document: { getElementById(id: string): { textContent: string | null } | null; querySelectorAll(selector: string): { forEach(cb: (el: unknown, i: number) => void): void } };
declare function getComputedStyle(el: unknown, pseudo: string | null): { length: number; [i: number]: string; getPropertyValue(p: string): string };

async function snapshot(page: Page, css: string): Promise<string[]> {
  const lines: string[] = [];
  for (const width of WIDTHS) {
    await page.setViewport({ width, height: 900 });
    await page.setContent(html);
    lines.push(
      ...(await page.evaluate((text: string, w: number) => {
        const style = document.getElementById('under-test');
        if (style) style.textContent = text;
        const out: string[] = [];
        document.querySelectorAll('body *').forEach((el, i) => {
          for (const pseudo of [null, '::before', '::after']) {
            const cs = getComputedStyle(el, pseudo);
            for (let k = 0; k < cs.length; k++) out.push(`${w}|${i}${pseudo ?? ''}|${cs[k]}=${cs.getPropertyValue(cs[k])}`);
          }
        });
        return out;
      }, css, width)),
    );
  }
  return lines;
}

/** Differences, ignoring properties a level is documented to change. */
function diff(a: string[], b: string[], ignore: RegExp | undefined): string[] {
  const out: string[] = [];
  const bySet = new Set(b);
  for (const line of a) {
    if (bySet.has(line)) continue;
    const prop = line.split('|')[2].split('=')[0];
    if (ignore?.test(prop)) continue;
    out.push(line);
  }
  return out;
}

/**
 * Properties whose computed serialization keeps author syntax that does not affect painting,
 * e.g. explicit 0%/100% gradient stops. A difference here must pass the pixel comparison instead.
 */
const FREEZE = '*,*::before,*::after{animation-delay:-10s!important;animation-play-state:paused!important;transition:none!important}';
const PAINT_ONLY = /^(background-image|mask-image|border-image-source|list-style-image)$/;

/**
 * Largest per-channel difference between full-page screenshots of the two stylesheets.
 * Chromium dithers gradients, so rendering the same CSS twice can differ by 1.
 */
async function maxPixelDifference(page: Page, cssA: string, cssB: string): Promise<number> {
  let max = 0;
  for (const width of WIDTHS) {
    const shots: string[] = [];
    for (const css of [cssA, cssB]) {
      await page.setViewport({ width, height: 900 });
      await page.setContent(html);
      // Screenshots freeze animations at a fixed point (fadeIn, spinner) so frames are comparable.
      await page.evaluate((text: string) => {
        const style = document.getElementById('under-test');
        if (style) style.textContent = text;
      }, css + FREEZE);
      shots.push('data:image/png;base64,' + Buffer.from(await page.screenshot({ fullPage: true })).toString('base64'));
    }
    await page.setContent('<canvas id="c"></canvas>');
    max = Math.max(max, await page.evaluate(compareImages, shots[0], shots[1]));
  }
  return max;
}

declare const Image: new () => { onload: () => void; src: string; width: number; height: number };
// Runs in the browser.
async function compareImages(a: string, b: string): Promise<number> {
  const load = (src: string): Promise<InstanceType<typeof Image>> => new Promise((resolve) => { const img = new Image(); img.onload = () => resolve(img); img.src = src; });
  const [ia, ib] = [await load(a), await load(b)];
  if (ia.width !== ib.width || ia.height !== ib.height) return 255;
  const canvas = document.getElementById('c') as unknown as { width: number; height: number; getContext(t: '2d'): { drawImage(i: unknown, x: number, y: number): void; getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray }; clearRect(x: number, y: number, w: number, h: number): void } };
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

describe('browser: computed styles are unchanged', function () {
  this.timeout(120000);
  let browser: Browser | undefined;
  let page: Page;

  before(async function () {
    const { findBrowser } = (await import(pathToFileURL(join(root, 'scripts', 'browser.mjs')).href)) as { findBrowser(): string };
    const puppeteer = (await import('puppeteer-core')).default;
    browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true });
    page = await browser.newPage();
  });

  after(async () => {
    await browser?.close();
  });

  const cases: { level: OptimizationLevel; ignore?: RegExp }[] = [
    { level: 'none' },
    { level: 'conservative' },
    { level: 'standard' },
    { level: 'advanced' },
    // Aggressive renames @keyframes, rebases z-index and rewrites custom property text by design.
    { level: 'aggressive', ignore: /^(animation-name|z-index|--.*)$/ },
  ];

  for (const name of ['site.css', 'modern.css']) {
    for (const { level, ignore } of cases) {
      for (const mode of level === 'none' ? (['minify', 'oneRulePerLine', 'structured', 'pretty'] as const) : (['minify', 'pretty'] as const)) {
        it(`${name}: ${mode} × ${level}`, async () => {
          const css = fixture(name);
          const original = await snapshot(page, css);
          assert.ok(original.length > 1000, 'snapshot captured styles');
          const output = await run(css, mode, { level });
          const differences = diff(original, await snapshot(page, output), ignore);
          const structural = differences.filter((line) => !PAINT_ONLY.test(line.split('|')[2].split('=')[0]));
          assert.deepEqual(structural.slice(0, 10), [], `${structural.length} computed values differ`);
          if (differences.length > 0) {
            const max = await maxPixelDifference(page, css, output);
            assert.ok(max <= 2, `${differences.length} paint values differ in serialization and pixels differ by up to ${max}`);
          }
        });
      }
    }
  }

  it('sanity: the pixel comparison detects a visible change', async () => {
    const css = fixture('site.css');
    assert.ok((await maxPixelDifference(page, css, css.replace('#f5f5f5 100%', '#e0e0e0 100%'))) > 2);
  });

  it('sanity: a real change is detected', async () => {
    const css = fixture('site.css');
    const differences = diff(await snapshot(page, css), await snapshot(page, css.replace('.note { color: green; }', '')), undefined);
    assert.ok(differences.length > 0);
  });
});
