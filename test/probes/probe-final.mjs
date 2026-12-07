/**
 * Probe 7: hide only the callout popup and compare screenshot vs canvas.
 */

import { writeFile } from 'node:fs/promises';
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

await page.addStyleTag({
  content: `.appsElementsCowCalloutContainer,
              .appsElementsPositionedSurfaceContainer,
              .appsElementsCalloutAnchorPaddingContainer { display: none !important; }`,
});
await page.waitForTimeout(2000);

const cdp = await context.newCDPSession(page);
const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
await writeFile('/tmp/gds-final-shot.png', Buffer.from(data, 'base64'));

const tile = await page.evaluate(() => {
  const canvas = Array.from(document.querySelectorAll('canvas')).sort(
    (a, b) => b.width * b.height - a.width * a.height,
  )[0];
  const rect = canvas.getBoundingClientRect();
  return {
    url: canvas.toDataURL('image/png'),
    rect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) },
  };
});
await writeFile('/tmp/gds-final-tile.png', Buffer.from(tile.url.split(',')[1], 'base64'));
console.log('tile rect:', JSON.stringify(tile.rect));
console.log('-> /tmp/gds-final-shot.png, /tmp/gds-final-tile.png');

process.exit(0);
