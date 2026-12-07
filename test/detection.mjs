/**
 * Checks how Google sees the browser: navigator.webdriver and the
 * "controlled by automated test software" infobar are what trigger the
 * "This browser or app may not be secure" page.
 *
 * Run: node test/detection.mjs
 */

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

async function probe(label, options) {
  const context = await chromium.launchPersistentContext(
    mkdtempSync(join(tmpdir(), 'gds-detect-')),
    options,
  );
  const page = context.pages()[0] || (await context.newPage());
  await page.goto('https://example.com', { waitUntil: 'domcontentloaded' }).catch(() => {});
  const result = await page.evaluate(() => ({
    webdriver: navigator.webdriver,
    ua: navigator.userAgent,
    plugins: navigator.plugins.length,
  }));
  await context.close();
  console.log(`${label}\n  navigator.webdriver = ${result.webdriver}\n  UA = ${result.ua}`);
  return result;
}

const before = await probe('Default Playwright launch:', {
  channel: 'chrome',
  headless: false,
  viewport: null,
});

const after = await probe('With the anti detection switches:', {
  channel: 'chrome',
  headless: false,
  viewport: null,
  ignoreDefaultArgs: ['--enable-automation'],
  args: [
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-blink-features=AutomationControlled',
  ],
});

console.log('');
console.log(`default: webdriver=${before.webdriver} -> patched: webdriver=${after.webdriver}`);
console.log(
  after.webdriver === false
    ? 'OK: the browser no longer reports itself as automated.'
    : 'FAIL: the automation flag is still visible.',
);
process.exitCode = after.webdriver === false ? 0 : 1;
