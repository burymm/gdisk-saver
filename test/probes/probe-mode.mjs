/**
 * Probe 12: the View > Mode submenu.
 */

import { chromium } from 'playwright-core';

const id = process.argv[2] || 'DOC_ID';

const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];
const page = context.pages()[0] || (await context.newPage());
await page.setViewportSize({ width: 1440, height: 900 });

await page.goto(`https://docs.google.com/document/d/${id}/edit`, {
  waitUntil: 'domcontentloaded',
});
await page.waitForTimeout(8000);

await page.getByText('Вид', { exact: true }).first().click({ force: true });
await page.waitForTimeout(1000);

// hover the "Режим" entry to open its submenu
const mode = page.getByText('Режим', { exact: false }).first();
await mode.hover({ force: true }).catch((e) => console.log('hover failed:', e.message.split('\n')[0]));
await page.waitForTimeout(1500);

const submenus = await page.evaluate(() =>
  Array.from(document.querySelectorAll('[role="menu"]'))
    .filter((menu) => {
      const style = getComputedStyle(menu);
      const rect = menu.getBoundingClientRect();
      return style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 0;
    })
    .map((menu) => menu.innerText.replace(/\s+/g, ' ').trim()),
);
console.log('visible menus:');
for (const menu of submenus) console.log('  -', menu.slice(0, 300));

// the entries of the submenu
const entries = await page.evaluate(() =>
  Array.from(document.querySelectorAll('[role="menuitem"]'))
    .filter((el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden';
    })
    .map((el) => (el.getAttribute('aria-label') || el.innerText || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean),
);
console.log('\nvisible menu entries:');
for (const entry of entries) console.log('  -', entry.slice(0, 120));

process.exit(0);
