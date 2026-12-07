/**
 * Probe 5: find the sheet (page) element and the scroll container,
 * then verify that scrolling repaints the tiles.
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

const structure = await page.evaluate(() => {
  const rectOf = (el) => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  };

  // scroll containers
  const scrollers = Array.from(document.querySelectorAll('*'))
    .filter((el) => el.scrollHeight > el.clientHeight + 50 && el.clientHeight > 200)
    .slice(0, 6)
    .map((el) => ({
      cls: String(el.className).slice(0, 60),
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollTop: el.scrollTop,
      rect: rectOf(el),
    }));

  // elements that look like the sheet
  const pageish = Array.from(document.querySelectorAll('*'))
    .filter((el) => /page|sheet|kix-doc/i.test(String(el.className)))
    .slice(0, 10)
    .map((el) => ({
      cls: String(el.className).slice(0, 70),
      rect: rectOf(el),
      bg: getComputedStyle(el).backgroundColor,
    }));

  return { scrollers, pageish };
});

console.log('scrollers:', JSON.stringify(structure.scrollers, null, 1));
console.log('page-ish:', JSON.stringify(structure.pageish, null, 1));

// scroll and see whether the tiles change
const before = await page.evaluate(() =>
  Array.from(document.querySelectorAll('canvas')).map((c) => c.toDataURL('image/png').length),
);
await page.evaluate(() => {
  const scroller = Array.from(document.querySelectorAll('*')).find(
    (el) => el.scrollHeight > el.clientHeight + 50 && el.clientHeight > 200,
  );
  if (scroller) scroller.scrollTop += 400;
});
await page.waitForTimeout(2500);
const after = await page.evaluate(() =>
  Array.from(document.querySelectorAll('canvas')).map((c) => c.toDataURL('image/png').length),
);
console.log('tile data-url sizes before:', before.join(', '));
console.log('tile data-url sizes after :', after.join(', '));

process.exit(0);
