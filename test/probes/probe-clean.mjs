/**
 * Probe 3: hide the application chrome and look at the bare document.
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

const hideCss = `
  .appsElementsCowCalloutContainer,
  .appsElementsCalloutAnchorPaddingContainer,
  .docs-material,
  .c-wiz-iw,
  #header,
  .docs-header,
  .appbar,
  [role="banner"],
  .docs-iw,
  .kix-toolbar,
  .kix-navigator,
  .docs-sidepanel,
  .kix-appview > .kix-scroller,
  .ib { display: none !important; }
`;
await page.addStyleTag({ content: hideCss });
await page.waitForTimeout(2000);

// what is left in the app view?
const layout = await page.evaluate(() => {
  const view = document.querySelector('.kix-appview');
  const children = view
    ? Array.from(view.children).map((el) => ({
        cls: String(el.className).slice(0, 50),
        rect: (() => {
          const r = el.getBoundingClientRect();
          return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
        })(),
      }))
    : [];
  return { children, scrollHeight: document.scrollingElement.scrollHeight };
});
console.log('appview children:', JSON.stringify(layout, null, 1));

await page.screenshot({ path: '/tmp/gds-clean.png' });
console.log('-> /tmp/gds-clean.png');

process.exit(0);
