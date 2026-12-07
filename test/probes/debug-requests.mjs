import { chromium } from 'playwright-core';

const id = process.argv[2] || 'DOC_ID';
const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];
const page = context.pages()[0] || (await context.newPage());

const seen = [];
page.on('request', (req) => {
  const url = req.url();
  if (!/docs\.google\.com/.test(url)) return;
  if (/favicon|\.css|\.js|\.png|\.woff|\.gif/.test(url)) return;
  const headers = req.headers();
  const interesting = Object.keys(headers).filter(
    (h) => !/^(accept|accept-encoding|accept-language|user-agent|sec-|referer|upgrade-insecure|pragma|cache-control|connection|host|content-length|cookie)$/i.test(h),
  );
  seen.push({
    method: req.method(),
    url: url.replace(/^https:\/\/docs\.google\.com/, '').slice(0, 160),
    headerNames: interesting.join(', '),
    resourceType: req.resourceType(),
  });
});

await page.goto(`https://docs.google.com/document/d/${id}/edit`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(10000);

console.log('requests:', seen.length);
for (const r of seen.slice(0, 20)) {
  console.log(`${r.method} [${r.resourceType}] ${r.url}`);
  if (r.headerNames) console.log(`   headers: ${r.headerNames}`);
}
process.exit(0);
