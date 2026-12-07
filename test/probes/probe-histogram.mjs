/**
 * Probe 14: histograms of the strip - where are the page borders?
 */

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

const work = await context.newPage();
await work.goto('about:blank');

const result = await work.evaluate(async (input) => {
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

  const isInk = (i) => !(data[i] > 245 && data[i + 1] > 245 && data[i + 2] > 245);

  const columnCounts = new Array(width).fill(0);
  const rowCounts = new Array(height).fill(0);
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * 4;
      if (!isInk(i)) continue;
      columnCounts[x] += 1;
      rowCounts[y] += 1;
    }
  }

  const strongColumns = columnCounts
    .map((count, x) => ({ x, count }))
    .filter((entry) => entry.count > height * 0.05)
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  // rows with ink across a wide range = horizontal page borders
  const wideRows = rowCounts
    .map((count, y) => ({ y, count }))
    .filter((entry) => entry.count > width * 0.12)
    .map((entry) => entry.y);

  const groups = [];
  for (const y of wideRows) {
    const last = groups[groups.length - 1];
    if (last && y - last.to <= 3) last.to = y;
    else groups.push({ from: y, to: y });
  }

  return {
    dpr,
    strip: { width, height },
    strongColumns,
    horizontalBorderGroups: groups,
  };
}, capture);

console.log(JSON.stringify(result, null, 1));
await work.close();
process.exit(0);
