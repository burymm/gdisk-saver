/**
 * Debug helper: opens the document in the attached browser and prints what the
 * page shows (title + visible text), plus the visible text of the 403 page.
 */

import { chromium } from 'playwright-core';

const id = process.argv[2] || 'DOC_ID';

const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];

const response = await context.request.get(
  `https://docs.google.com/document/d/${id}/export?format=docx`,
  { failOnStatusCode: false },
);
const html = (await response.body()).toString('utf8');
const text = html
  .replace(/<script[\s\S]*?<\/script>/g, ' ')
  .replace(/<style[\s\S]*?<\/style>/g, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();
console.log(`403 page text:\n  ${text.slice(0, 500)}\n`);

const page = context.pages()[0] || (await context.newPage());
await page.goto(`https://docs.google.com/document/d/${id}/edit`, {
  waitUntil: 'domcontentloaded',
});
await page.waitForTimeout(6000);
console.log('page title:', await page.title());
console.log('page url  :', page.url());

const bodyText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 400));
console.log(`visible text:\n  ${bodyText}\n`);

// The account that is actually active in this profile.
const accounts = await page.evaluate(async () => {
  const res = await fetch('https://myaccount.google.com/email?hl=en', { credentials: 'include' });
  const text = await res.text();
  const match = text.match(/[\w.+-]+@[\w-]+\.[\w.]+/g);
  return match ? match.slice(0, 3) : [];
});
console.log('accounts in profile:', accounts.join(', ') || '(not detected)');

await browser.close();
