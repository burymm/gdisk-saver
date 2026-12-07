/**
 * Debug helper: extracts the document text through the system clipboard.
 *
 * The Docs renderer draws the text on a canvas, so the DOM does not contain it.
 * Selecting all and copying inside the app fills the system clipboard, which is
 * then read with pbpaste.
 *
 * Run: node test/debug-clipboard.mjs <doc-id>
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';

const run = promisify(execFile);
const id = process.argv[2] || 'DOC_ID';

const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];
const page = context.pages()[0] || (await context.newPage());

await page.bringToFront();
await page.goto(`https://docs.google.com/document/d/${id}/edit`, {
  waitUntil: 'domcontentloaded',
});
await page.waitForTimeout(6000);

// Focus the editor canvas.
const canvas = page.locator('canvas').first();
if (await canvas.count()) {
  await canvas.click({ position: { x: 120, y: 120 }, timeout: 5000 }).catch(() => {});
}
await page.waitForTimeout(800);

await page.keyboard.press('Meta+A');
await page.waitForTimeout(600);
await page.keyboard.press('Meta+C');
await page.waitForTimeout(1200);

const { stdout } = await run('pbpaste');
console.log(`clipboard length: ${stdout.length}`);
console.log('--- text ---');
console.log(stdout.slice(0, 1500));

await browser.close();
