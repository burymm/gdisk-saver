/**
 * Probe: how does the Drive UI announce the number of items, and does the
 * listing see all of them?
 */

import { chromium } from 'playwright-core';

const folderId = process.argv[2];

const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];
const page = context.pages()[0] || (await context.newPage());
await page.setViewportSize({ width: 1440, height: 900 });

await page.goto(`https://drive.google.com/drive/folders/${folderId}`, {
  waitUntil: 'domcontentloaded',
});
await page.waitForTimeout(6000);

const info = await page.evaluate(() => {
  const ids = Array.from(document.querySelectorAll('[data-id]'))
    .map((el) => el.getAttribute('data-id'))
    .filter((id) => id && /^[a-zA-Z0-9_-]{20,}$/.test(id));
  const unique = new Set(ids);

  // where does the ui show the number of items?
  const counters = [];
  for (const el of document.querySelectorAll('[aria-label], [role="status"], [role="tooltip"], span, div')) {
    const label = el.getAttribute('aria-label') || '';
    const text = (el.textContent || '').trim();
    const candidate = label || text;
    if (/^\d+\s*(items?|объект|файл|files?)/i.test(candidate) && candidate.length < 60) {
      counters.push({ tag: el.tagName, cls: String(el.className).slice(0, 40), candidate });
    }
  }

  // which element scrolls the list?
  const scrollers = [];
  for (const el of document.querySelectorAll('div')) {
    if (el.scrollHeight > el.clientHeight + 50 && el.clientHeight > 200) {
      scrollers.push({
        cls: String(el.className).slice(0, 60),
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        scrollTop: el.scrollTop,
      });
    }
  }

  return {
    idsInDom: ids.length,
    uniqueIds: unique.size,
    counters: counters.slice(0, 12),
    scrollers: scrollers.slice(0, 6),
    windowScroll: { scrollY: window.scrollY, docHeight: document.documentElement.scrollHeight },
  };
});

console.log(JSON.stringify(info, null, 1));
process.exit(0);
