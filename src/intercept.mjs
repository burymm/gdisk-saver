/**
 * Interception of files that can be opened but not downloaded.
 *
 * When the owner of a file disabled the download, the Drive UI still plays the
 * file in its preview: the browser asks for the bytes of the file and the
 * answer can be saved. The tool watches the requests of the preview page and
 * writes the answer of the media request to the disk.
 */

import { streamToFile } from './binary.mjs';

const MEDIA_HOSTS = /googleusercontent\.com|drive\.google\.com\/.*download/i;

/** File types that are never the file we are looking for. */
function isInteresting(headers) {
  const type = headers['content-type'] || '';
  if (!type) return false;
  if (type.startsWith('text/html')) return false;
  if (type.startsWith('application/json')) return false;
  if (type.startsWith('text/css')) return false;
  if (type.includes('javascript')) return false;
  return true;
}

/**
 * Opens the preview of a file and saves the media that the browser requests.
 *
 * @param {import('playwright-core').BrowserContext} context
 * @param {import('playwright-core').Page} page
 * @param {{id: string, destination: string, timeout?: number}} options
 */
export async function interceptFile(context, page, { id, destination, timeout = 60000 }) {
  const found = [];

  const onResponse = (response) => {
    const url = response.url();
    if (!MEDIA_HOSTS.test(url)) return;
    const headers = response.headers();
    if (!isInteresting(headers)) return;
    found.push({ url, type: headers['content-type'], length: Number(headers['content-length'] || 0) });
  };

  page.on('response', onResponse);

  try {
    await page
      .goto(`https://drive.google.com/file/d/${id}/preview`, {
        waitUntil: 'domcontentloaded',
        timeout,
      })
      .catch(() => {});

    const deadline = Date.now() + timeout;
    while (Date.now() < deadline && !found.length) {
      await page.waitForTimeout(500);
    }

    if (!found.length) {
      throw new Error('The preview did not request the file.');
    }

    // The biggest answer is the file itself.
    const candidate = found.sort((a, b) => b.length - a.length)[0];

    const result = await streamToFile(context, {
      url: candidate.url,
      destination,
      resume: true,
    });

    return { ...result, url: candidate.url, type: candidate.type };
  } finally {
    page.off('response', onResponse);
  }
}
