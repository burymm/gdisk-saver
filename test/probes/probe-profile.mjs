/**
 * Probe 13: save the raw captures and report the ink profile of the strip.
 */

import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { captureDocument } from '../../src/capture.mjs';

const id = process.argv[2] || 'DOC_ID';

const browser = await chromium.connectOverCDP('http://localhost:9222');
const context = browser.contexts()[0];
const page = context.pages()[0] || (await context.newPage());

const capture = await captureDocument(context, page, {
  id,
  kind: 'doc',
  viewport: { width: 1440, height: 900 },
});

for (const [index, data] of capture.images.entries()) {
  await writeFile(`/tmp/gds-cap-${index}.png`, Buffer.from(data, 'base64'));
}
console.log(`captures written: ${capture.images.length}`);
console.log(`offsets: ${capture.offsets.join(', ')}`);
console.log(`doc height: ${capture.docHeight}`);

// ink profile of the strip, computed in the browser
const work = await context.newPage();
await work.goto('about:blank');
const profile = await work.evaluate(async (input) => {
  const images = await Promise.all(
    input.images.map(
      (src) =>
        new Promise((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = reject;
          image.src = `data:image/png;base64,${src}`;
        }),
    ),
  );
  const dpr = images[0].width / input.width;
  const width = Math.round(input.width * dpr);
  const height = Math.round(input.docHeight * dpr);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  images.forEach((image, index) => {
    ctx.drawImage(image, 0, Math.round(input.offsets[index] * dpr));
  });
  const { data } = ctx.getImageData(0, 0, width, height);

  const rows = new Array(height).fill(0);
  const columns = new Array(width).fill(0);
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * 4;
      if (data[i] > 245 && data[i + 1] > 245 && data[i + 2] > 245) continue;
      rows[y] += 1;
      columns[x] += 1;
    }
  }

  // gaps: consecutive rows with almost no ink
  const gaps = [];
  let start = null;
  const limit = Math.max(3, Math.round(height * 0.001));
  for (let y = 0; y < height; y += 1) {
    const empty = rows[y] <= limit;
    if (empty && start === null) start = y;
    if (!empty && start !== null) {
      if (y - start > 20) gaps.push({ from: start, to: y, size: y - start });
      start = null;
    }
  }
  if (start !== null && height - start > 20) gaps.push({ from: start, to: height, size: height - start });

  const inkedColumns = columns
    .map((count, x) => ({ x, count }))
    .filter((entry) => entry.count > height * 0.0002);

  return {
    dpr,
    strip: { width, height },
    gaps,
    firstInkedColumn: inkedColumns.length ? inkedColumns[0].x : -1,
    lastInkedColumn: inkedColumns.length ? inkedColumns[inkedColumns.length - 1].x : -1,
    rightEdgeColumns: columns.slice(width - 60).map((count, i) => `${width - 60 + i}:${count}`).join(' '),
  };
}, capture);

console.log(JSON.stringify(profile, null, 1));
await work.close();
process.exit(0);
