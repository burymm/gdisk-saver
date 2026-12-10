/**
 * Folder enumeration: reads the items of a Google Drive folder from the
 * (authenticated) web UI and returns their ids and names.
 */

import { KIND, resourceKeyFrom } from './links.mjs';
import { resolveCanonicalUrl, resolveTarget } from './download.mjs';
import { withRetry } from './retry.mjs';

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

/** Merges the items of two snapshots, keeping the first name of an id. */
function mergeItems(previous, found) {
  const merged = new Map(previous.map((item) => [item.id, item]));
  for (const item of found) if (!merged.has(item.id)) merged.set(item.id, item);
  return Array.from(merged.values());
}

/**
 * Scrolls the list of the folder.
 *
 * The Drive UI scrolls an inner container, not the window, so the container
 * that holds the items is looked up first.
 */
async function scrollList(page) {
  return page.evaluate(() => {
    const item = document.querySelector('[data-id]');
    let element = item;
    while (element) {
      if (element.scrollHeight > element.clientHeight + 10 && element.clientHeight > 100) {
        const before = element.scrollTop;
        element.scrollTop = before + Math.round(element.clientHeight * 0.9);
        element.dispatchEvent(new Event('scroll', { bubbles: true }));
        return { moved: element.scrollTop > before, where: String(element.className).slice(0, 40) };
      }
      element = element.parentElement;
    }
    const before = window.scrollY;
    window.scrollBy(0, document.body.scrollHeight);
    return { moved: window.scrollY > before, where: 'window' };
  });
}

/**
 * Lists every item of a Drive folder.
 *
 * The navigation is retried: on a huge folder the Drive UI drops the
 * connection from time to time. The list is read until it stops growing and
 * the items of every snapshot are kept, so a slow rendering cannot hide an
 * item.
 *
 * @param {import('playwright-core').BrowserContext} context
 * @param {import('playwright-core').Page} page
 * @param {{folderId?: string, folderUrl?: string, maxScrolls?: number,
 *          retries?: number, settle?: number}} options
 */
export async function listFolder(
  context,
  page,
  { folderId, folderUrl, maxScrolls = 25, retries = 3, settle = 3 },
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

      // The list is rendered piece by piece: wait until it stops growing.
      let items = [];
      let stable = 0;
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline) {
        const found = await collectItems(page);
        const merged = mergeItems(items, found);
        stable = merged.length === items.length ? stable + 1 : 0;
        items = merged;
        if (stable >= settle) break;
        // eslint-disable-next-line no-await-in-loop
        await page.waitForTimeout(500);
      }

      // Long folders are virtualised: scroll until nothing new appears.
      for (let i = 0; i < maxScrolls; i += 1) {
        const before = items.length;
        // eslint-disable-next-line no-await-in-loop
        const scroll = await scrollList(page);
        // eslint-disable-next-line no-await-in-loop
        await page.waitForTimeout(1200);
        items = mergeItems(items, await collectItems(page));
        if (items.length === before && !scroll.moved) break;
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
    resolve = resolveTarget,
    canonical = resolveCanonicalUrl,
    resourceKey = null,
  },
) {
  let items;
  try {
    items = await list(context, page, { folderId, folderUrl });
  } catch (error) {
    yield { type: 'error', path, folderId, error };
    return;
  }

  // The files of a shared drive are only reachable with the key of the drive.
  // The key comes with the link of the folder, so it is looked up here when
  // the run did not bring it along.
  let folderKey = resourceKey;
  if (!folderKey && !String(folderId).startsWith('http')) {
    try {
      folderKey = resourceKeyFrom(await canonical(context, folderId));
    } catch {
      folderKey = null;
    }
  }

  yield { type: 'folder', path, count: items.length };

  for (const item of items) {
    let target;
    try {
      // The network drops from time to time: the answer about the item is
      // worth another try, otherwise the file is lost for the whole run.
      target = await withRetry(() => resolve(context, item.id), {
        attempts: 3,
        delayMs: 1000,
      });
    } catch (error) {
      yield { type: 'error', path: [...path, item.name], id: item.id, error };
      continue;
    }

    const kind = target.kind || KIND.FILE;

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

      // The children of a shared drive are only reachable with its key.
      const childKey = resourceKeyFrom(folderUrl) || target.resourceKey || folderKey;

      yield* walkFolder(context, page, {
        folderId: folderUrl || item.id,
        recursive,
        path: [...path, item.name],
        seen,
        list,
        resolve,
        canonical,
        resourceKey: childKey,
      });
      continue;
    }

    yield {
      type: 'file',
      id: item.id,
      kind,
      name: item.name,
      path,
      // The key of the shared drive the file lives in.
      resourceKey: target.resourceKey || folderKey,
      // A shortcut points at another file: the download wants the target.
      targetId: target.targetId || null,
    };
  }
}
