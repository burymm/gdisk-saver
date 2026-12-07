import { chromium } from 'playwright-core';
const id = process.argv[2] || 'DOC_ID';
const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];
const page = context.pages()[0] || (await context.newPage());
await page.setViewportSize({ width: 1440, height: 900 });
await page.goto(`https://docs.google.com/document/d/${id}/edit`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(7000);
// close the restrictions popup
await page.getByRole('button', { name: 'OK' }).click().catch(() => {});
await page.waitForTimeout(500);
const fileBtn = page.locator('[role="menuitem"], button').filter({ hasText: /^Файл$/ }).first();
console.log('file button count:', await fileBtn.count());
await fileBtn.click({ force: true }).catch((e) => console.log('click error:', e.message.split('\n')[0]));
await page.waitForTimeout(1500);
await page.screenshot({ path: '/tmp/gds-menu.png' });
const menuText = await page.evaluate(() => {
  const menus = Array.from(document.querySelectorAll('[role="menu"]'));
  return menus.map((m) => m.innerText.replace(/\s+/g, ' ')).join(' | ');
});
console.log('menu text:', menuText.slice(0, 600));
await browser.close();
