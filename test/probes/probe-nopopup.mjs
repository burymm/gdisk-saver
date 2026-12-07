/**
 * Probe 6: close the restrictions popup, then compare
 *   - the CDP screenshot
 *   - the canvas bitmap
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

// close the callout by clicking its OK button
const closed = await page.evaluate(() => {
  const candidates = Array.from(
    document.querySelectorAll('button, [role="button"], div'),
  ).filter((el) => (el.textContent || '').trim() === 'OK');
  const button = candidates[candidates.length - 1];
  if (!button) return false;
  button.click();
  return true;
});
console.log('popup closed:', closed);
await page.waitForTimeout(2500);

const cdp = await context.newCDPSession(page);
const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
await writeFile('/tmp/gds-shot-nopopup.png', Buffer.from(data, 'base64'));
console.log('screenshot -> /tmp/gds-shot-nopopup.png');

const tile = await page.evaluate(() => {
  const canvas = Array.from(document.querySelectorAll('canvas')).sort(
    (a, b) => b.width * b.height - a.width * a.height,
  )[0];
  return canvas ? canvas.toDataURL('image/png') : null;
});
if (tile) {
  await writeFile('/tmp/gds-tile-nopopup.png', Buffer.from(tile.split(',')[1], 'base64'));
  console.log('tile -> /tmp/gds-tile-nopopup.png');
}

process.exit(0);
