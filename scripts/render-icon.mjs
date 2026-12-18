// Renders media/icon.svg to media/icon.png (256×256, transparent) with a local Edge/Chrome.
import { readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { findBrowser } from './browser.mjs';

const svg = readFileSync(new URL('../media/icon.svg', import.meta.url), 'utf8');
const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 256, height: 256 });
await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
await page.screenshot({ path: new URL('../media/icon.png', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'), omitBackground: true, clip: { x: 0, y: 0, width: 256, height: 256 } });
await browser.close();
console.log('media/icon.png written');
