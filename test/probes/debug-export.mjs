/**
 * Debug helper: attaches to the running Chrome and prints what Google answers
 * for the document page and for the export endpoint.
 *
 * Run: node test/debug-export.mjs <doc-id>
 */

import { chromium } from 'playwright-core';

const id = process.argv[2] || 'DOC_ID';

const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];
const cookies = await context.cookies();
console.log(
  'google cookies:',
  cookies
    .filter((cookie) => cookie.domain.includes('google.com'))
    .map((cookie) => cookie.name)
    .join(', '),
);

const urls = [
  `https://docs.google.com/document/d/${id}/edit`,
  `https://docs.google.com/document/d/${id}/export?format=docx`,
  `https://docs.google.com/document/d/${id}/export?format=txt`,
  `https://drive.google.com/open?id=${id}`,
];

for (const url of urls) {
  const response = await context.request.get(url, {
    failOnStatusCode: false,
    maxRedirects: 0,
  });
  console.log(`\n${url}\n  -> ${response.status()} ${response.headers()['content-type'] || ''}`);
  console.log(`  location: ${response.headers()['location'] || '(none)'}`);
  if (response.status() >= 400) {
    const body = (await response.body()).toString('utf8');
    console.log(`  body: ${body.replace(/\s+/g, ' ').slice(0, 300)}`);
  }
}

// The same request with a browser-like header set.
const response = await context.request.get(
  `https://docs.google.com/document/d/${id}/export?format=docx`,
  {
    failOnStatusCode: false,
    headers: {
      Referer: `https://docs.google.com/document/d/${id}/edit`,
      Accept: '*/*',
    },
  },
);
console.log(`\nwith Referer -> ${response.status()}`);

await browser.close();
