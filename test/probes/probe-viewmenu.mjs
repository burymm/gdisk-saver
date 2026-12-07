/**
 * Probe 10: the View menu - is there a "pages" mode?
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

// open the "Вид" menu
const view = page.getByText('Вид', { exact: true }).first();
console.log('view button count:', await page.getByText('Вид', { exact: true }).count());
await view.click({ force: true }).catch((error) => console.log('click failed:', error.message.split('\n')[0]));
await page.waitForTimeout(1500);

await page.screenshot({ path: '/tmp/gds-view-menu.png' });

const menus = await page.evaluate(() =>
  Array.from(document.querySelectorAll('[role="menu"]'))
    .map((menu) => menu.innerText.replace(/\s+/g, ' ').trim())
    .filter(Boolean),
);
console.log('open menus:');
for (const menu of menus) console.log('  -', menu.slice(0, 400));

process.exit(0);
