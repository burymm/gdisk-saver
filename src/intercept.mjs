/**
 * Interception of files that can be opened but not downloaded.
 *
 * When the owner of a file disabled the download, the Drive UI still plays the
 * file in its preview: the browser asks for the bytes of the file and the
 * answer can be saved. The tool watches the requests of the preview page and
 * writes the answer of the media request to the disk.
 *
 * A video is played in pieces, so the browser asks for ranges of it. The
 * address of the media is the same for every piece, so the tool asks for it
 * again from the beginning and writes the whole file.
 */

import { streamToFile } from './binary.mjs';

// The bytes of a file come from the hosts of Google: the pictures of a
// preview from "*.googleusercontent.com", the videos from
// "drive.usercontent.google.com" and the downloads from "drive.google.com".
const MEDIA_HOSTS = /googleusercontent\.com|usercontent\.google\.com|drive\.google\.com\/.*download/i;

/** True when the answer comes from a host that serves the bytes of a file. */
export function mediaHost(url) {
  return MEDIA_HOSTS.test(String(url || ''));
}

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

/** The type of the file that is looked for, to tell it from the pictures. */
function typeMatches(candidate, expected) {
  if (!expected) return true;
  const type = String(candidate.type || '').toLowerCase();
  if (expected === 'video') return type.startsWith('video/');
  if (expected === 'image') return type.startsWith('image/');
  if (expected === 'pdf') return type === 'application/pdf';
  return true;
}

/**
 * Picks the answer that carries the wanted file.
 *
 * The preview asks for the pictures of the page as well, so the type of the
 * file decides. Without a known type the biggest answer wins.
 */
export function pickMedia(found, expected = null) {
  if (!found.length) return null;

  const wanted = found.filter((candidate) => typeMatches(candidate, expected));
  const candidates = wanted.length ? wanted : found;
  return candidates.sort((a, b) => b.length - a.length)[0];
}

/**
 * Opens the preview of a file and saves the media that the browser requests.
 *
 * @param {import('playwright-core').BrowserContext} context
 * @param {import('playwright-core').Page} page
 * @param {{id: string, destination: string, timeout?: number,
 *          expected?: string, referer?: string}} options
 */
export async function interceptFile(
  context,
  page,
  { id, destination, timeout = 60000, expected = null, referer = null },
) {
  const found = [];
  const preview = `https://drive.google.com/file/d/${id}/preview`;

  const onResponse = (response) => {
    const url = response.url();
    if (!mediaHost(url)) return;
    const headers = response.headers();
    if (!isInteresting(headers)) return;
    found.push({
      url,
      type: headers['content-type'],
      length: Number(headers['content-length'] || 0),
    });
  };

  page.on('response', onResponse);

  try {
    await page
      .goto(preview, {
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

    // The media of the wanted type comes first, the biggest one wins after
    // that: the preview asks for the pictures of the page as well.
    const candidate = pickMedia(found, expected);
    if (!candidate) throw new Error('The preview did not request the file.');

    const headers = referer ? { Referer: referer } : {};

    const result = await streamToFile(context, {
      url: candidate.url,
      destination,
      resume: true,
      headers,
    });

    return { ...result, url: candidate.url, type: candidate.type };
  } finally {
    page.off('response', onResponse);
  }
}
