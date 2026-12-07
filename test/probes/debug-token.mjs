import { chromium } from 'playwright-core';
const id = process.argv[2] || 'DOC_ID';
const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];
const page = context.pages()[0] || (await context.newPage());

const found = [];
page.on('request', async (req) => {
  const url = req.url();
  if (!/googleapis\.com|drive\.google\.com\/.*(rpc|batchexecute)|docs\.google\.com\/.*(rpc|batchexecute)/.test(url)) return;
  const headers = await req.allHeaders().catch(() => ({}));
  const auth = headers.authorization || headers.Authorization;
  if (auth) found.push({ url: url.slice(0, 110), auth: `${auth.slice(0, 28)}...` });
});

await page.goto(`https://docs.google.com/document/d/${id}/edit`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(9000);
console.log('requests with Authorization:', found.length);
for (const f of found.slice(0, 12)) console.log(' ', f.auth, '|', f.url);
process.exit(0);
