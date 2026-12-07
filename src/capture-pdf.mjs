/**
 * Fallback for documents that can be read but not exported.
 *
 * Google refuses every export endpoint when the owner disabled the download
 * for viewers. The document is then captured from the rendered page and
 * stored as a PDF of images.
 */

import { captureDocument, cleanTitle } from './capture.mjs';
import { buildPdf } from './pdf.mjs';
import { safeFileName } from './util.mjs';

export const CAPTURE_VIEWPORT = { width: 1440, height: 900 };

/**
 * Captures a document and returns it as a PDF.
 *
 * @param {import('playwright-core').BrowserContext} context
 * @param {import('playwright-core').Page} page
 * @param {{id: string, kind: string, paper?: 'A4'|'Letter'}} target
 */
export async function captureAsPdf(context, page, { id, kind, paper = 'A4', viewport = CAPTURE_VIEWPORT }) {
  const capture = await captureDocument(context, page, {
    id,
    kind,
    viewport,
  });

  const { pdf, pageCount } = await buildPdf(context, page, capture, { paper });

  const title = cleanTitle(capture.title) || id;

  return {
    body: pdf,
    fileName: `${safeFileName(title, id)}.pdf`,
    contentType: 'application/pdf',
    size: pdf.length,
    pageCount,
  };
}
