/**
 * Probe 8: the multi page document.
 *  - which element scrolls
 *  - how the canvas tiles behave while scrolling
 *  - where the content ends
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
await page.waitForTimeout(9000);

await page.addStyleTag({
  content: `.appsElementsCowCalloutContainer,
              .appsElementsPositionedSurfaceContainer,
              .appsElementsCalloutAnchorPaddingContainer { display: none !important; }`,
});
await page.waitForTimeout(1000);

const scrollers = await page.evaluate(() => {
  const found = [];
  for (const el of document.querySelectorAll('div, main, section')) {
    const style = getComputedStyle(el);
    const scrollable =
      style.overflowY === 'auto' || style.overflowY === 'scroll' || style.overflow === 'auto';
    const canScroll = el.scrollHeight > el.clientHeight + 20;
    if (scrollable || canScroll) {
      const rect = el.getBoundingClientRect();
      found.push({
        cls: String(el.className).slice(0, 55),
        overflowY: style.overflowY,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        scrollTop: el.scrollTop,
        rect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) },
      });
    }
  }
  return found.slice(0, 12);
});
console.log('scroll candidates:');
for (const s of scrollers) console.log(' ', JSON.stringify(s));

// tiles now
const tiles = await page.evaluate(() =>
  Array.from(document.querySelectorAll('canvas')).map((canvas) => {
    const rect = canvas.getBoundingClientRect();
    return {
      cls: String(canvas.className).slice(0, 30),
      y: Math.round(rect.y),
      h: Math.round(rect.height),
      bytes: canvas.toDataURL('image/png').length,
    };
  }),
);
console.log('tiles:', JSON.stringify(tiles));

process.exit(0);
