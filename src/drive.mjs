/**
 * Folder enumeration: reads the items of a Google Drive folder from the
 * (authenticated) web UI and returns their ids and names.
 */

import { KIND } from './links.mjs';
import { resolveCanonicalUrl, resolveKind } from './download.mjs';

const ITEM_ID_RE = /^[a-zA-Z0-9_-]{20,}$/;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
 * The navigation is retried: on a huge folder the Drive UI drops the
 * connection from time to time.
 *
 * @param {import('playwright-core').BrowserContext} context
 * @param {import('playwright-core').Page} page
 * @param {{folderId?: string, folderUrl?: string, maxScrolls?: number,
 *          retries?: number}} options
 */
export async function listFolder(
  context,
  page,
  { folderId, folderUrl, maxScrolls = 25, retries = 3 },
) {
  const url =
    folderUrl ||
    (String(folderId).startsWith('http')
      ? String(folderId)
      : `https://drive.google.com/drive/folders/${folderId}`);

  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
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
    } catch (error) {
      lastError = error;
      if (attempt >= retries) break;
      // The page may be in a broken state, start from a blank one.
      await page.goto('about:blank').catch(() => {});
      await sleep(2000 * (attempt + 1));
    }
  }

  throw lastError;
}

/**
 * Walks a folder tree and yields what it finds.
 *
 * The generator is the heart of the resume: a file is handed over to the
 * downloader as soon as it is seen, so a failure deep in the tree does not
 * cancel the files that were already handed over.
 *
 * @yields {{type: 'file'|'folder'|'error'|'skipped', ...}}
 */
export async function* walkFolder(
  context,
  page,
  {
    folderId,
    folderUrl,
    recursive = true,
    path = [],
    seen = new Set(),
    list = listFolder,
    resolve = resolveKind,
    canonical = resolveCanonicalUrl,
  },
) {
  let items;
  try {
    items = await list(context, page, { folderId, folderUrl });
  } catch (error) {
    yield { type: 'error', path, folderId, error };
    return;
  }

  yield { type: 'folder', path, count: items.length };

  for (const item of items) {
    let kind;
    try {
      kind = await resolve(context, item.id);
    } catch (error) {
      yield { type: 'error', path: [...path, item.name], id: item.id, error };
      continue;
    }

    if (kind === KIND.FOLDER) {
      if (!recursive) {
        yield { type: 'skipped', path: [...path, item.name], reason: 'a sub folder' };
        continue;
      }
      if (seen.has(item.id)) {
        yield { type: 'skipped', path: [...path, item.name], reason: 'a loop' };
        continue;
      }
      seen.add(item.id);

      // The canonical URL keeps the resourcekey of shared folders.
      let folderUrl = null;
      try {
        folderUrl = await canonical(context, item.id);
      } catch {
        folderUrl = null;
      }

      yield* walkFolder(context, page, {
        folderId: folderUrl || item.id,
        recursive,
        path: [...path, item.name],
        seen,
        list,
        resolve,
        canonical,
      });
      continue;
    }

    yield { type: 'file', id: item.id, kind, name: item.name, path };
  }
}
