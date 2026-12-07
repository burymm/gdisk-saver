/**
 * Smoke test: launches the browser, checks the API surface and the export
 * endpoint behaviour for a public / unauthorized document.
 */

import { chromium } from 'playwright-core';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const profile = mkdtempSync(join(tmpdir(), 'gds-profile-'));

const context = await chromium.launchPersistentContext(profile, {
  channel: 'chrome',
  headless: true,
  viewport: null,
});
console.log('browser launched, channel=chrome');
console.log('context.request available:', typeof context.request?.get === 'function');

const id = process.argv[2] || 'TESTDOCID0123456789ABCDEFGHIJKL';
const url = `https://docs.google.com/document/d/${id}/export?format=docx`;
const response = await context.request.get(url, { failOnStatusCode: false, maxRedirects: 5 });
console.log('export status:', response.status());
console.log('content-type:', response.headers()['content-type']);
console.log('content-disposition:', response.headers()['content-disposition'] || '(none)');

// Redirect probe used for kind detection.
const probe = await context.request.get(`https://drive.google.com/open?id=${id}`, {
  maxRedirects: 0,
  failOnStatusCode: false,
});
console.log('open status:', probe.status());
console.log('open location:', probe.headers()['location'] || '(none)');

await context.close();
console.log('done');
