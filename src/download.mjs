/**
 * Downloading logic: exports editor documents in their native format and
 * fetches binary Drive files through the direct download endpoint.
 */

import { KIND, NATIVE_FORMAT, SUPPORTED_FORMATS, binaryDownloadUrl, exportUrl, idFromUrl, kindLabel, openUrl } from './links.mjs';
import { fileNameFromDisposition } from './util.mjs';

const HTML_TYPES = ['text/html', 'application/xhtml+xml'];

/** Extracts the target of the "virus scan warning" download form, if present. */
function extractConfirmForm(html) {
  const form = /<form[^>]*id="download-form"[^>]*action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/i.exec(html);
  if (!form) return null;
  const action = form[1].replace(/&amp;/g, '&');
  const params = new URLSearchParams();
  for (const [, name, value] of form[2].matchAll(
    /<input[^>]*name="([^"]+)"[^>]*value="([^"]*)"/gi,
  )) {
    params.set(name, value);
  }
  return { url: action, params };
}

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

/** Resolves the canonical URL of an id ("open" redirects to the owning app). */
export async function resolveCanonicalUrl(context, id) {
  const response = await context.request.get(openUrl(id), {
    maxRedirects: 0,
    failOnStatusCode: false,
  });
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
 * @param {{kind: string, id: string, format?: string|null}} target
 */
export async function fetchDocument(context, { kind, id, format = null }) {
  const isBinary = kind === KIND.FILE;
  const targetFormat = isBinary ? null : format || NATIVE_FORMAT[kind];
  const url = isBinary ? binaryDownloadUrl(id) : exportUrl(kind, id, targetFormat);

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
      throw new Error('Received an HTML page instead of the file - the file is not accessible.');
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
