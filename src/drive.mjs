/**
 * Folder enumeration: reads the items of a Google Drive folder from the
 * (authenticated) web UI and returns their ids and names.
 */

const ITEM_ID_RE = /^[a-zA-Z0-9_-]{20,}$/;

async function collectItems(page) {
  return page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('[data-id]'));
    const items = [];
    for (const node of nodes) {
      const id = node.getAttribute('data-id');
      if (!id || !/^[a-zA-Z0-9_-]{20,}$/.test(id)) continue;

      const tooltip = node.querySelector('[data-tooltip]');
      const ariaLabel = node.querySelector('[aria-label]');
      const cell = node.querySelector('[role="gridcell"]');
      const name = (
        tooltip?.getAttribute('data-tooltip') ||
        ariaLabel?.getAttribute('aria-label') ||
        cell?.textContent ||
        ''
      )
        .trim()
        .replace(/\s+/g, ' ');
      if (!name) continue;
      items.push({ id, name });
    }
    const seen = new Map();
    for (const item of items) if (!seen.has(item.id)) seen.set(item.id, item);
    return Array.from(seen.values());
  });
}

/**
 * Lists every item of a Drive folder.
 *
 * @param {import('playwright-core').BrowserContext} context
 * @param {import('playwright-core').Page} page
 * @param {{folderId?: string, folderUrl?: string, maxScrolls?: number}} options
 */
export async function listFolder(context, page, { folderId, folderUrl, maxScrolls = 25 }) {
  const url =
    folderUrl ||
    (String(folderId).startsWith('http')
      ? String(folderId)
      : `https://drive.google.com/drive/folders/${folderId}`);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-id]', { timeout: 30000 }).catch(() => {});

  let items = await collectItems(page);
  for (let i = 0; i < maxScrolls; i += 1) {
    const before = items.length;
    await page.evaluate(() => window.scrollBy(0, document.body.scrollHeight));
    await page.waitForTimeout(1200);
    items = await collectItems(page);
    if (items.length === before) break;
  }

  return items.filter((item) => ITEM_ID_RE.test(item.id));
}
