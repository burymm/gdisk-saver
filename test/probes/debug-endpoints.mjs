import { chromium } from 'playwright-core';

const id = process.argv[2] || 'DOC_ID';
const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];

const urls = [
  `https://docs.google.com/document/d/${id}/preview`,
  `https://docs.google.com/feeds/id/document/${id}/full?alt=json`,
  `https://docs.google.com/document/d/${id}/pdf`,
  `https://docs.google.com/document/d/${id}/txt`,
  `https://docs.google.com/document/d/${id}/export?format=html`,
  `https://docs.google.com/document/d/${id}/edit?tab=t.0&output=html`,
];

for (const url of urls) {
  const res = await context.request.get(url, { failOnStatusCode: false, maxRedirects: 3 });
  const body = await res.body();
  const sample = body.subarray(0, 90).toString('utf8').replace(/\s+/g, ' ');
  const type = String(res.headers()['content-type']).slice(0, 28);
  console.log(`${res.status()} | ${type} | ${url.slice(28, 95)}`);
  console.log(`     ${sample}`);
}
process.exit(0);
