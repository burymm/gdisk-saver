/**
 * Binary files: videos, archives, uploaded documents.
 *
 * The browser is only used to hold the session, the bytes are streamed with
 * node's fetch, so a file of any size fits into the disk and not into the
 * memory. An interrupted file continues with a HTTP range request.
 */

import { createWriteStream } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { extractConfirmForm, htmlAnswerError } from './html.mjs';
import { withRetry } from './retry.mjs';
import { fileNameFromDisposition } from './util.mjs';

const REDIRECTS = [301, 302, 303, 307, 308];

export { extractConfirmForm };

/**
 * A fetch that carries the cookies of the browser context and follows the
 * redirects by hand, so that the cookies are always taken for the host that
 * is actually addressed.
 *
 * The network of a laptop drops from time to time: a request that failed
 * because of that is tried again.
 */
export async function fetchWithCookies(context, url, { headers = {}, maxRedirects = 10 } = {}) {
  let current = url;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const cookies = await context.cookies([current]);
    const cookieHeader = cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ');

    const response = await withRetry(
      () =>
        fetch(current, {
          headers: cookieHeader ? { ...headers, Cookie: cookieHeader } : { ...headers },
          redirect: 'manual',
        }),
      { attempts: 3, delayMs: 1000 },
    );

    if (!REDIRECTS.includes(response.status)) return response;

    const location = response.headers.get('location');
    if (!location) return response;
    await response.body?.cancel().catch(() => {});
    current = new URL(location, current).toString();
  }

  throw new Error(`Too many redirects for ${url}`);
}

/**
 * Streams a binary file to the disk.
 *
 * @param {import('playwright-core').BrowserContext} context
 * @param {{url: string, destination: string, resume?: boolean,
 *          headers?: Record<string, string>,
 *          onProgress?: (bytes: number, total: number) => void}} options
 */
export async function streamToFile(
  context,
  { url, destination, resume = true, onProgress, headers: extraHeaders = {} },
) {
  await mkdir(dirname(destination), { recursive: true });

  let existing = 0;
  if (resume) {
    try {
      existing = (await stat(destination)).size;
    } catch {
      existing = 0;
    }
  }

  const headers = existing > 0 ? { Range: `bytes=${existing}-` } : {};
  let response = await fetchWithCookies(context, url, { headers: { ...extraHeaders, ...headers } });

  // A range that starts behind the end of the file means the file on the disk
  // is already complete.
  if (response.status === 416) {
    const info = await stat(destination);
    return { bytes: info.size, complete: true };
  }

  // The virus scan warning is an html page with a confirmation form.
  const type = response.headers.get('content-type') || '';
  if (type.includes('text/html')) {
    const html = await response.text();
    const form = extractConfirmForm(html);
    if (!form) {
      throw htmlAnswerError(html);
    }
    const target = `${new URL(form.url, url).toString()}?${form.params.toString()}`;
    response = await fetchWithCookies(context, target);
  }

  if (response.status === 416) {
    // The file is already complete on the disk.
    const info = await stat(destination);
    return { bytes: info.size, complete: true };
  }

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} while downloading the file.`);
  }

  const append = response.status === 206 && existing > 0;
  if (!append) existing = 0;

  const total = Number(response.headers.get('content-length') || 0) + existing;
  let written = existing;

  const body = Readable.fromWeb(response.body);
  body.on('data', (chunk) => {
    written += chunk.length;
    if (onProgress) onProgress(written, total);
  });

  await pipeline(body, createWriteStream(destination, { flags: append ? 'a' : 'w' }));

  return {
    bytes: written,
    complete: true,
    total,
    // The name that the grid shows has no extension ("Закрытие смены Видео"),
    // the server sends the true one ("Закрытие смены.mp4").
    fileName: fileNameFromDisposition(response.headers.get('content-disposition')),
    contentType: response.headers.get('content-type') || null,
  };
}

/**
 * Writes an empty file, used when a download was interrupted and the partial
 * file has to be removed.
 */
export async function truncateFile(path) {
  await writeFile(path, '');
}
