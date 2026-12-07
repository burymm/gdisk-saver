/**
 * Probe 2: dismiss the restrictions popup, then look at the rendered document.
 */

import { chromium } from 'playwright-core';

const id = process.argv[2] || 'DOC_ID';

const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];
const page = context.pages()[0] || (await context.newPage());
await page.setViewportSize({ width: 1440, height: 900 });

await page.goto(`https://docs.google.com/document/d/${id}/edit`, {
  waitUntil: 'domcontentloaded',
});
await page.waitForTimeout(8000);

await page.getByRole('button', { name: 'OK' }).click({ timeout: 5000 }).catch(() => {});
await page.waitForTimeout(1500);

const canvases = await page.evaluate(() =>
  Array.from(document.querySelectorAll('canvas')).map((canvas, index) => {
    const rect = canvas.getBoundingClientRect();
    return {
      index,
      cls: String(canvas.className).slice(0, 40),
      y: Math.round(rect.y),
      h: Math.round(rect.height),
      area: Math.round(rect.width * rect.height),
    };
  }),
);
console.log('canvases:', JSON.stringify(canvases));

const largest = canvases.sort((a, b) => b.area - a.area)[0];
await page.locator('canvas').nth(largest.index).screenshot({ path: '/tmp/gds-canvas2.png' });
console.log('canvas shot -> /tmp/gds-canvas2.png');

await page.screenshot({ path: '/tmp/gds-page2.png' });
console.log('page shot   -> /tmp/gds-page2.png');

// How far does the document scroll?
const scroll = await page.evaluate(() => ({
  scrollHeight: document.scrollingElement?.scrollHeight,
  innerHeight: window.innerHeight,
  bodyHeight: document.body.scrollHeight,
}));
console.log('scroll info:', JSON.stringify(scroll));

process.exit(0);
