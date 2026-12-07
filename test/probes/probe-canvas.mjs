/**
 * Probe 4: is the document content readable?
 *  A) canvas.toDataURL()  - reads the canvas bitmap directly
 *  B) CDP Page.captureScreenshot with fromSurface true / false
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
await page.waitForTimeout(9000);

const cdp = await context.newCDPSession(page);

// A) read the canvas bitmap from the page
const dataUrls = await page.evaluate(() =>
  Array.from(document.querySelectorAll('canvas')).map((canvas) => {
    try {
      return { w: canvas.width, h: canvas.height, url: canvas.toDataURL('image/png') };
    } catch (error) {
      return { w: canvas.width, h: canvas.height, error: error.message };
    }
  }),
);
for (const [index, item] of dataUrls.entries()) {
  if (item.error) {
    console.log(`canvas ${index}: ERROR ${item.error}`);
    continue;
  }
  const buffer = Buffer.from(item.url.split(',')[1], 'base64');
  await writeFile(`/tmp/gds-todataurl-${index}.png`, buffer);
  console.log(`canvas ${index}: ${item.w}x${item.h} -> ${buffer.length} bytes`);
}

// B) CDP screenshots
for (const fromSurface of [true, false]) {
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface,
    captureBeyondViewport: false,
  });
  const buffer = Buffer.from(data, 'base64');
  await writeFile(`/tmp/gds-shot-${fromSurface}.png`, buffer);
  console.log(`captureScreenshot fromSurface=${fromSurface}: ${buffer.length} bytes`);
}

process.exit(0);
