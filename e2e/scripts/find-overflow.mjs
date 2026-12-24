// node scripts/find-overflow.mjs <path> <width> <height>: elements reaching past the screen's right edge
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const state = JSON.parse(fs.readFileSync(new URL('../.stack-state.json', import.meta.url)));
const [p = '/', w = '1024', h = '768'] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: +w, height: +h }, reducedMotion: 'reduce' });
await page.goto(state.E2E_BASE_URL + p, { waitUntil: 'networkidle' });
console.log(await page.evaluate((vw) => ({ scrollWidth: document.documentElement.scrollWidth, offenders: [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > vw + 1).slice(0, 8).map((e) => `${e.tagName}.${String(e.className).slice(0, 80)} right=${Math.round(e.getBoundingClientRect().right)}`) }), +w));
await browser.close();
