/**
 * Parsing of Google Drive / Docs links into a target descriptor.
 */

export const KIND = {
  DOC: 'doc',
  SHEET: 'sheet',
  SLIDES: 'slides',
  FILE: 'file',
  FOLDER: 'folder',
  UNKNOWN: 'unknown',
};

/** Native export formats per document kind. */
export const NATIVE_FORMAT = {
  [KIND.DOC]: 'docx',
  [KIND.SHEET]: 'xlsx',
  [KIND.SLIDES]: 'pptx',
  [KIND.FILE]: null,
};

export const SUPPORTED_FORMATS = {
  [KIND.DOC]: ['docx', 'odt', 'pdf', 'txt', 'html', 'rtf'],
  [KIND.SHEET]: ['xlsx', 'ods', 'pdf', 'csv', 'html', 'tsv'],
  [KIND.SLIDES]: ['pptx', 'odp', 'pdf', 'txt', 'html'],
  [KIND.FILE]: [],
};

const PATTERNS = [
  { kind: KIND.DOC, re: /\/document\/d\/([a-zA-Z0-9-_]{10,})/ },
  { kind: KIND.SHEET, re: /\/spreadsheets\/d\/([a-zA-Z0-9-_]{10,})/ },
  { kind: KIND.SLIDES, re: /\/presentation\/d\/([a-zA-Z0-9-_]{10,})/ },
  { kind: KIND.FILE, re: /\/file\/d\/([a-zA-Z0-9-_]{10,})/ },
  { kind: KIND.FOLDER, re: /\/folders\/([a-zA-Z0-9-_]{10,})/ },
];

const RAW_ID_RE = /^[a-zA-Z0-9-_]{20,}$/;

/**
 * @param {string} input link or bare document id
 * @returns {{kind: string, id: string|null, raw: string}}
 */
export function parseLink(input) {
  const raw = String(input || '').trim().replace(/^["'«]|["'»]$/g, '').trim();
  if (!raw) return { kind: KIND.UNKNOWN, id: null, raw };

  for (const { kind, re } of PATTERNS) {
    const match = re.exec(raw);
    if (match) return { kind, id: match[1], raw };
  }

  if (RAW_ID_RE.test(raw)) return { kind: KIND.UNKNOWN, id: raw, raw };

  return { kind: KIND.UNKNOWN, id: null, raw };
}

/** Builds the export URL used to download a Google editor document. */
export function exportUrl(kind, id, format) {
  switch (kind) {
    case KIND.DOC:
      return `https://docs.google.com/document/d/${id}/export?format=${format}`;
    case KIND.SHEET:
      return `https://docs.google.com/spreadsheets/d/${id}/export?format=${format}`;
    case KIND.SLIDES:
      return `https://docs.google.com/presentation/d/${id}/export?format=${format}`;
    default:
      return null;
  }
}

/** URL of the "open" endpoint which redirects to the owning application. */
export function openUrl(id) {
  return `https://drive.google.com/open?id=${id}`;
}

/** URL of the direct binary download endpoint for Drive files. */
export function binaryDownloadUrl(id, resourceKey = null) {
  const key = resourceKey ? `&resourcekey=${encodeURIComponent(resourceKey)}` : '';
  return `https://drive.google.com/uc?export=download&id=${id}${key}`;
}

/**
 * The key of a shared drive in a url.
 *
 * The files of a shared drive are only reachable with the key that the link
 * of the drive carries. Without it Drive answers with an html page instead of
 * the file.
 */
export function resourceKeyFrom(url) {
  const match = /[?&]resourcekey=([^&#]+)/i.exec(String(url || ''));
  return match ? decodeURIComponent(match[1]) : null;
}

/** Human readable label for a kind. */
export function kindLabel(kind) {
  switch (kind) {
    case KIND.DOC:
      return 'Google Doc';
    case KIND.SHEET:
      return 'Google Sheet';
    case KIND.SLIDES:
      return 'Google Slides';
    case KIND.FILE:
      return 'Drive file';
    case KIND.FOLDER:
      return 'Drive folder';
    default:
      return 'unknown';
  }
}

/**
 * The id of the document behind a url.
 *
 * A shortcut in Drive points to another file: the export endpoints do not
 * accept the id of the shortcut, only the id of the target.
 */
export function idFromUrl(url) {
  const match = /\/(?:document|spreadsheets|presentation|file)\/d\/([a-zA-Z0-9_-]+)/.exec(
    String(url || ''),
  );
  return match ? match[1] : null;
}
