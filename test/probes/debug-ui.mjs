/**
 * Debug helper: tries the export in different ways and reports what works.
 *
 *  1. navigation from the browser (real headers)
 *  2. the Docs UI: File > Download > Word
 */

import { chromium } from 'playwright-core';

const id = process.argv[2] || 'DOC_ID';

const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];
const page = context.pages()[0] || (await context.newPage());

// 1) Plain navigation to the export URL.
console.log('1) navigation to the export URL ...');
try {
  const response = await page.goto(
    `https://docs.google.com/document/d/${id}/export?format=docx`,
    { waitUntil: 'domcontentloaded', timeout: 30000 },
  );
  console.log('   status:', response?.status(), 'url:', page.url());
  const text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 200));
  console.log(`   text: ${text}`);
} catch (error) {
  console.log(`   navigation error: ${error.message.split('\n')[0]}`);
}

// 2) The download button of the Docs UI.
console.log('\n2) File > Download > Word (.docx) ...');
await page.goto(`https://docs.google.com/document/d/${id}/edit?tab=t.0`, {
  waitUntil: 'domcontentloaded',
});
await page.waitForTimeout(5000);

const download = page.waitForEvent('download', { timeout: 30000 }).catch(() => null);

await page.getByRole('menuitem', { name: 'Файл', exact: true }).click().catch(async () => {
  await page.getByText('Файл', { exact: true }).first().click();
});
await page.waitForTimeout(1200);

const downloadItem = page.getByRole('menuitem', { name: /Скачать|Download/ }).first();
await downloadItem.click().catch((error) => console.log('   menu error:', error.message.split('\n')[0]));
await page.waitForTimeout(1200);

const wordItem = page.getByText(/Microsoft Word|\.docx|\bdocx\b/i).first();
await wordItem.click().catch((error) => console.log('   format error:', error.message.split('\n')[0]));

const result = await download;
if (result) {
  const path = await result.path();
  const fs = await import('node:fs/promises');
  const stat = await fs.stat(path);
  console.log(`   OK: ${result.suggestedFilename()} (${stat.size} bytes)`);
  console.log(`   path: ${path}`);
} else {
  console.log('   no download event');
}

await browser.close();
