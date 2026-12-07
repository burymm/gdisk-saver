/**
 * Probe for the screenshot -> PDF pipeline:
 *  1. geometry of the canvas that carries the document
 *  2. whether the canvas actually renders (element screenshot)
 *  3. whether CDP Page.printToPDF works in a headed Chrome
 *  4. whether Google's own /print view is reachable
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

// 1) canvas geometry
const canvases = await page.evaluate(() => {
  return Array.from(document.querySelectorAll('canvas')).map((canvas, index) => {
    const rect = canvas.getBoundingClientRect();
    return {
      index,
      cls: String(canvas.className).slice(0, 60),
      parentCls: String(canvas.parentElement?.className || '').slice(0, 60),
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      w: Math.round(rect.width),
      h: Math.round(rect.height),
      attrW: canvas.width,
      attrH: canvas.height,
      area: Math.round(rect.width * rect.height),
    };
  });
});
console.log('canvases:');
for (const c of canvases) console.log(' ', JSON.stringify(c));

const docCanvas = canvases.sort((a, b) => b.area - a.area)[0];
console.log(`\ndocument canvas: #${docCanvas.index} ${docCanvas.w}x${docCanvas.h}`);

// 2) element screenshot of the document area
const handle = await page.locator('canvas').nth(docCanvas.index);
await handle.screenshot({ path: '/tmp/gds-canvas.png' }).catch((error) => {
  console.log('canvas screenshot failed:', error.message.split('\n')[0]);
});
console.log('canvas screenshot written');

// 3) CDP printToPDF in a headed Chrome
const cdp = await context.newCDPSession(page);
try {
  const { data } = await cdp.send('Page.printToPDF', {
    printBackground: true,
    paperWidth: 8.27,
    paperHeight: 11.69,
    marginTop: 0,
    marginBottom: 0,
    marginLeft: 0,
    marginRight: 0,
  });
  await writeFile('/tmp/gds-print.pdf', Buffer.from(data, 'base64'));
  console.log('printToPDF: ok, bytes =', Buffer.from(data, 'base64').length);
} catch (error) {
  console.log('printToPDF failed:', error.message.split('\n')[0]);
}

// 4) the print view of Google Docs
const printResponse = await context.request.get(
  `https://docs.google.com/document/d/${id}/print`,
  { failOnStatusCode: false },
);
console.log('\n/print status:', printResponse.status());

process.exit(0);
