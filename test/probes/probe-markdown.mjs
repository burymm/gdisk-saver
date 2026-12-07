/**
 * Probe 11: "Copy as Markdown" from the Edit menu.
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';

const run = promisify(execFile);
const id = process.argv[2] || 'DOC_ID';

const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];
const page = context.pages()[0] || (await context.newPage());
await page.setViewportSize({ width: 1440, height: 900 });

await page.goto(`https://docs.google.com/document/d/${id}/edit`, {
  waitUntil: 'domcontentloaded',
});
await page.waitForTimeout(8000);

// clear the clipboard so we can see a fresh write
await page.evaluate(() => navigator.clipboard.writeText('SENTINEL').catch(() => {}));

// open the Edit menu
await page.getByText('Правка', { exact: true }).first().click({ force: true });
await page.waitForTimeout(1200);

const item = page.getByText('Скопировать как Markdown', { exact: false }).first();
console.log('menu item visible:', await item.isVisible().catch(() => false));
await item.click({ force: true }).catch((error) => console.log('click failed:', error.message.split('\n')[0]));
await page.waitForTimeout(1500);

const { stdout } = await run('pbpaste');
console.log('--- clipboard ---');
console.log(stdout.slice(0, 800));
console.log(`--- length: ${stdout.length}`);

process.exit(0);
