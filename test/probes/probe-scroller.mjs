/**
 * Probe 9: locate the real scroll container of the document.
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

const info = await page.evaluate(() => {
  const rows = [];
  for (const el of document.querySelectorAll('*')) {
    if (el.scrollHeight > 1200) {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      rows.push({
        tag: el.tagName,
        cls: String(el.className).slice(0, 50),
        overflowY: style.overflowY,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        scrollTop: el.scrollTop,
        rect: { y: Math.round(rect.y), h: Math.round(rect.height) },
      });
    }
  }
  rows.sort((a, b) => b.scrollHeight - a.scrollHeight);
  return {
    rows: rows.slice(0, 10),
    docScrollTop: document.scrollingElement?.scrollTop,
    docScrollHeight: document.scrollingElement?.scrollHeight,
    winScrollY: window.scrollY,
  };
});

console.log(JSON.stringify(info, null, 1));

// try scrolling the most likely container and see what moves
const moved = await page.evaluate(() => {
  const target = Array.from(document.querySelectorAll('*')).find(
    (el) => el.scrollHeight > 1200 && el.clientHeight > 400,
  );
  if (!target) return 'no candidate';
  const before = target.scrollTop;
  target.scrollTop = 600;
  return {
    cls: String(target.className).slice(0, 60),
    before,
    after: target.scrollTop,
    max: target.scrollHeight - target.clientHeight,
  };
});
console.log('scroll attempt:', JSON.stringify(moved));
await page.waitForTimeout(2000);

const afterTiles = await page.evaluate(() =>
  Array.from(document.querySelectorAll('canvas')).map((c) => {
    const r = c.getBoundingClientRect();
    return { y: Math.round(r.y), bytes: c.toDataURL('image/png').length };
  }),
);
console.log('tiles after scroll:', JSON.stringify(afterTiles));

process.exit(0);
