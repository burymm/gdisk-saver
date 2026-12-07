/**
 * Test of the capture -> pdf pipeline against the live document.
 */

import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { captureDocument } from '../../src/capture.mjs';
import { buildPdf } from '../../src/pdf.mjs';

const id = process.argv[2] || 'DOC_ID';

const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];
const page = context.pages()[0] || (await context.newPage());

const started = Date.now();
const capture = await captureDocument(context, page, {
  id,
  kind: 'doc',
  viewport: { width: 1440, height: 900 },
});

console.log(`captures : ${capture.images.length}`);
console.log(`offsets  : ${capture.offsets.join(', ')}`);
console.log(`doc      : ${capture.width}x${capture.docHeight} (viewport ${capture.captureHeight})`);

const { pdf, pageCount, detection } = await buildPdf(context, page, capture, { paper: 'A4' });
await writeFile('/tmp/gds-result.pdf', pdf);

console.log(`pages    : ${pageCount}`);
console.log(`sheet    : x ${detection.left}..${detection.right}`);
console.log(`borders  : ${detection.borders.join(', ')}`);
console.log(`pdf      : ${pdf.length} bytes -> /tmp/gds-result.pdf`);
console.log(`time     : ${((Date.now() - started) / 1000).toFixed(1)}s`);

process.exit(0);
