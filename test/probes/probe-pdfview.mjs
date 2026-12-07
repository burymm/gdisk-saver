import { chromium } from 'playwright-core';
const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];
const page = await context.newPage();
await page.setViewportSize({ width: 1100, height: 1400 });
await page.goto('file:///tmp/gds-result.pdf', { waitUntil: 'load' });
await page.waitForTimeout(4000);
for (let i = 0; i < 3; i++) {
  await page.screenshot({ path: `/tmp/gds-pdfview-${i}.png` });
  await page.keyboard.press('PageDown');
  await page.waitForTimeout(1500);
}
console.log('screenshots written');
process.exit(0);
