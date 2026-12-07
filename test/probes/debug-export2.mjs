import { chromium } from 'playwright-core';
const id = process.argv[2] || 'DOC_ID';
const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];
for (const fmt of ['docx', 'pdf', 'txt']) {
  const res = await context.request.get(`https://docs.google.com/document/d/${id}/export?format=${fmt}`, { failOnStatusCode: false });
  const cd = res.headers()['content-disposition'] || '';
  console.log(`${fmt}: ${res.status()} | ${res.headers()['content-type']} | ${cd.slice(0, 60)}`);
}
// also the drive endpoints
for (const url of [`https://drive.google.com/open?id=${id}`, `https://drive.google.com/uc?export=download&id=${id}`]) {
  const res = await context.request.get(url, { failOnStatusCode: false, maxRedirects: 0 });
  console.log(`${url.slice(0, 45)}: ${res.status()} -> ${(res.headers()['location'] || '').slice(0, 80)}`);
}
process.exit(0);
