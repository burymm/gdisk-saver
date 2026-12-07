/**
 * Probe 15: what are the extra "border" rows?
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

const rows = await work.evaluate(async (input) => {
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
  const canvas = document.createElement('canvas');
  canvas.width = input.width;
  canvas.height = input.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  images.forEach((image, index) => {
    ctx.drawImage(image, 0, input.offsets[index], input.width, input.captureHeight);
  });
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);

  const describe = (y) => {
    let count = 0;
    let first = -1;
    let last = -1;
    for (let x = 286; x <= 1081; x += 1) {
      const i = (y * canvas.width + x) * 4;
      if (data[i] > 245 && data[i + 1] > 245 && data[i + 2] > 245) continue;
      count += 1;
      if (first === -1) first = x;
      last = x;
    }
    return { y, count, first, last };
  };

  return [15, 1003, 1035, 1139, 1148, 1244, 1276, 1308, 1340, 2272].map(describe);
}, { ...capture, height: capture.docHeight });

console.log(JSON.stringify(rows, null, 1));
await work.close();
process.exit(0);
