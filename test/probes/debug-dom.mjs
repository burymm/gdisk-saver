/**
 * Debug helper: inspects the DOM of a Google Docs page to find the element
 * that holds the document text.
 *
 * Run: node test/debug-dom.mjs <doc-id>
 */

import { chromium } from 'playwright-core';

const id = process.argv[2] || 'DOC_ID';

const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];
const page = context.pages()[0] || (await context.newPage());

await page.goto(`https://docs.google.com/document/d/${id}/edit`, {
  waitUntil: 'domcontentloaded',
});
await page.waitForTimeout(7000);

const info = await page.evaluate(() => {
  const out = {};

  const canvas = document.querySelectorAll('canvas');
  out.canvases = canvas.length;
  out.iframes = document.querySelectorAll('iframe').length;

  const contenteditables = Array.from(document.querySelectorAll('[contenteditable="true"]'));
  out.contenteditables = contenteditables.map((el) => ({
    cls: el.className,
    len: (el.innerText || '').length,
    sample: (el.innerText || '').slice(0, 120),
  }));

  const candidates = ['.kix-appview', '.docs-editor', '.kix-doc', '.docs-paragraph', '.kix-line-view'];
  out.candidates = candidates.map((sel) => {
    const el = document.querySelector(sel);
    return {
      sel,
      count: document.querySelectorAll(sel).length,
      len: el ? (el.innerText || '').length : -1,
      sample: el ? (el.innerText || '').slice(0, 120) : '',
    };
  });

  // The deepest elements that actually carry text.
  const withText = Array.from(document.querySelectorAll('div,span,p'))
    .filter((el) => (el.innerText || '').trim().length > 5)
    .slice(0, 12)
    .map((el) => ({
      cls: String(el.className).slice(0, 80),
      tag: el.tagName,
      len: (el.innerText || '').length,
      sample: (el.innerText || '').slice(0, 80).replace(/\n/g, '\\n'),
    }));
  out.withText = withText;

  return out;
});

console.log(JSON.stringify(info, null, 2));
await browser.close();
