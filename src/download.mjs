/**
 * Downloading logic: exports editor documents in their native format and
 * fetches binary Drive files through the direct download endpoint.
 */

import { KIND, NATIVE_FORMAT, SUPPORTED_FORMATS, binaryDownloadUrl, exportUrl, idFromUrl, kindLabel, openUrl, resourceKeyFrom } from './links.mjs';
import { extractConfirmForm, htmlAnswerError } from './html.mjs';
import { withRetry } from './retry.mjs';
import { fileNameFromDisposition } from './util.mjs';

const HTML_TYPES = ['text/html', 'application/xhtml+xml'];

export { extractConfirmForm };

function guessExtension(kind, contentType) {
  const map = {
    'application/pdf': 'pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
    'application/vnd.oasis.opendocument.text': 'odt',
    'text/plain': 'txt',
    'text/csv': 'csv',
    'application/zip': 'zip',
    'application/msword': 'doc',
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.template': 'dotx',
  };
  const plain = String(contentType || '').split(';')[0].trim().toLowerCase();
  return map[plain] || null;
}

/**
 * Resolves the canonical URL of an id ("open" redirects to the owning app).
 *
 * The network of a laptop drops from time to time, so a request that failed
 * because of that is tried again.
 */
export async function resolveCanonicalUrl(context, id) {
  const response = await withRetry(
    () =>
      context.request.get(openUrl(id), {
        maxRedirects: 0,
        failOnStatusCode: false,
      }),
    { attempts: 3, delayMs: 1000 },
  );
  return response.headers()['location'] || null;
}

/**
 * The id of the file behind an id.
 *
 * For a shortcut in Drive the export endpoints answer 404: they want the id of
 * the target, which the "open" endpoint redirects to.
 */
export async function resolveTargetId(context, id) {
  try {
    const location = await resolveCanonicalUrl(context, id);
    return location ? idFromUrl(location) : null;
  } catch {
    return null;
  }
}

/**
 * Everything the "open" endpoint tells about an id.
 *
 * The redirect of `open?id=` names the owning application (the kind of the
 * file), the file behind a shortcut and the key of the shared drive the file
 * lives in. The key is needed for the download: without it Drive answers with
 * a web page instead of the file.
 *
 * @returns {Promise<{kind: string, targetId: string|null, resourceKey: string|null}>}
 */
export async function resolveTarget(context, id) {
  const location = (await resolveCanonicalUrl(context, id)) || '';

  let kind = KIND.FILE;
  if (/docs\.google\.com\/document\//.test(location)) kind = KIND.DOC;
  else if (/docs\.google\.com\/spreadsheets\//.test(location)) kind = KIND.SHEET;
  else if (/docs\.google\.com\/presentation\//.test(location)) kind = KIND.SLIDES;
  else if (/drive\.google\.com\/file\//.test(location)) kind = KIND.FILE;
  else if (/drive\.google\.com\/drive\/folders\//.test(location)) kind = KIND.FOLDER;

  const targetId = idFromUrl(location);
  const resourceKey = resourceKeyFrom(location);

  return {
    kind,
    targetId: targetId && targetId !== id ? targetId : null,
    resourceKey,
  };
}

/**
 * Detects the kind of a document when only an id is known.
 * Uses the `open?id=` redirect, which points to the owning application.
 */
export async function resolveKind(context, id) {
  const location = (await resolveCanonicalUrl(context, id)) || '';
  if (/docs\.google\.com\/document\//.test(location)) return KIND.DOC;
  if (/docs\.google\.com\/spreadsheets\//.test(location)) return KIND.SHEET;
  if (/docs\.google\.com\/presentation\//.test(location)) return KIND.SLIDES;
  if (/drive\.google\.com\/file\//.test(location)) return KIND.FILE;
  if (/drive\.google\.com\/drive\/folders\//.test(location)) return KIND.FOLDER;

  // Fallback: probe the export endpoints of every editor.
  for (const kind of [KIND.DOC, KIND.SHEET, KIND.SLIDES]) {
    const format = NATIVE_FORMAT[kind];
    const probe = await context.request.head(exportUrl(kind, id, format), {
      failOnStatusCode: false,
      maxRedirects: 5,
    });
    if (probe.status() === 200) {
      const type = probe.headers()['content-type'] || '';
      if (!HTML_TYPES.includes(type.split(';')[0].trim().toLowerCase())) return kind;
    }
  }
  return KIND.FILE;
}

/**
 * Downloads a document and returns its bytes plus a suggested file name.
 *
 * @param {import('playwright-core').BrowserContext} context
 * @param {{kind: string, id: string, format?: string|null, resourceKey?: string|null}} target
 */
export async function fetchDocument(context, { kind, id, format = null, resourceKey = null }) {
  const isBinary = kind === KIND.FILE;
  const targetFormat = isBinary ? null : format || NATIVE_FORMAT[kind];
  const url = isBinary
    ? binaryDownloadUrl(id, resourceKey)
    : exportUrl(kind, id, targetFormat);

  if (!url) {
    throw new Error(`Unsupported kind: ${kindLabel(kind)}`);
  }

  return downloadUrl(context, url, {
    binary: isBinary,
    id,
    kind,
    format: targetFormat,
  });
}

/**
 * Performs the HTTP request and turns the answer into bytes + a file name.
 * Exported separately so it can be tested against a local server.
 */
export async function downloadUrl(
  context,
  url,
  { binary = false, id = 'id', kind = KIND.FILE, format = null } = {},
) {
  const response = await context.request.get(url, {
    failOnStatusCode: false,
    maxRedirects: 10,
    timeout: 120000,
  });

  if (response.status() !== 200) {
    throw new Error(
      `HTTP ${response.status()} while downloading ${kindLabel(kind)} ${id}. ` +
        'Check that the account is signed in and has access to the file.',
    );
  }

  const contentType = response.headers()['content-type'] || '';
  let body = await response.body();

  // Large binary files return an interstitial with a confirmation form.
  if (binary && HTML_TYPES.includes(contentType.split(';')[0].trim().toLowerCase())) {
    const html = body.toString('utf8');
    const form = extractConfirmForm(html);
    if (!form) {
      throw htmlAnswerError(html);
    }
    const confirmed = await context.request.get(
      `${new URL(form.url, url).toString()}?${form.params.toString()}`,
      {
        failOnStatusCode: false,
        maxRedirects: 10,
        timeout: 300000,
      },
    );
    if (confirmed.status() !== 200) {
      throw new Error(`HTTP ${confirmed.status()} while confirming the binary download.`);
    }
    body = await confirmed.body();
    return finalize(body, confirmed.headers(), { id, kind, format });
  }

  return finalize(body, response.headers(), { id, kind, format });
}

function finalize(body, headers, { id, kind, format }) {
  const contentType = headers['content-type'] || '';
  const disposition = headers['content-disposition'];
  const suggested = fileNameFromDisposition(disposition);
  const extension = format || guessExtension(kind, contentType) || 'bin';
  const baseName = suggested
    ? suggested.replace(/\.[^.]{1,10}$/, '')
    : `${kind === KIND.FILE ? 'file' : kind}-${id}`;

  return {
    body,
    fileName: `${baseName}.${extension}`,
    contentType,
    size: body.length,
  };
}

/** Validates a user supplied format against the supported list of a kind. */
export function assertFormatSupported(kind, format) {
  const allowed = SUPPORTED_FORMATS[kind] || [];
  if (!allowed.includes(format)) {
    throw new Error(
      `Format "${format}" is not supported for ${kindLabel(kind)}. Allowed: ${allowed.join(', ')}`,
    );
  }
}
