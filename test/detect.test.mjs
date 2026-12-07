/**
 * Test of the page detection: a synthetic document with sheet borders and
 * page breaks must be split into the same number of pages.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { DETECT_PAGES_SCRIPT } from '../src/pdf.mjs';
import { cleanTitle } from '../src/capture.mjs';

const SHEET_LEFT = 286;
const SHEET_RIGHT = 1081;
const PAGE_HEIGHT = 1133;

/** Draws a sheet with a border, a gap between the pages and some content. */
const DRAW_DOCUMENT = `
function drawDocument(ctx, width, height, pages, sheetLeft, sheetRight, pageHeight) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  for (let page = 0; page < pages; page += 1) {
    const top = 15 + page * pageHeight;
    const bottom = top + pageHeight - 9;

    ctx.strokeStyle = '#dadce0';
    ctx.lineWidth = 1;
    ctx.strokeRect(sheetLeft + 0.5, top + 0.5, sheetRight - sheetLeft - 1, bottom - top - 1);

    ctx.fillStyle = '#000000';
    for (let line = 0; line < 20; line += 1) {
      ctx.fillRect(sheetLeft + 90, top + 40 + line * 18, 60, 8);
    }

    ctx.strokeStyle = '#000000';
    for (let row = 1; row <= 3; row += 1) {
      const y = bottom - 200 + row * 40;
      ctx.beginPath();
      ctx.moveTo(sheetLeft, y);
      ctx.lineTo(sheetRight, y);
      ctx.stroke();
    }
  }
}
`;

test('the detection finds the pages of a document', async () => {
  const browser = await chromium.launchPersistentContext(
    await mkdtemp(join(tmpdir(), 'gds-detect-')),
    { channel: 'chrome', headless: true, viewport: null },
  );
  const page = browser.pages()[0] || (await browser.newPage());
  await page.setViewportSize({ width: 1440, height: 900 });

  try {
    const result = await page.evaluate(
      async ({ detectSource, drawSource, input }) => {
        const detect = new Function(`return (${detectSource});`)();
        const draw = new Function(`${drawSource}; return drawDocument;`)();

        const width = 1384;
        const height = 15 + input.pages * input.pageHeight + 20;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        draw(ctx, width, height, input.pages, input.sheetLeft, input.sheetRight, input.pageHeight);

        const dataUrl = canvas.toDataURL('image/png');
        return detect({
          images: [dataUrl.split(',')[1]],
          offsets: [0],
          width,
          height,
          captureHeight: height,
        });
      },
      {
        detectSource: DETECT_PAGES_SCRIPT.toString(),
        drawSource: DRAW_DOCUMENT,
        input: {
          pages: 4,
          pageHeight: PAGE_HEIGHT,
          sheetLeft: SHEET_LEFT,
          sheetRight: SHEET_RIGHT,
        },
      },
    );

    assert.equal(result.ok, true, JSON.stringify(result));
    assert.ok(Math.abs(result.left - SHEET_LEFT) <= 2, `left = ${result.left}`);
    assert.ok(Math.abs(result.right - SHEET_RIGHT) <= 2, `right = ${result.right}`);
    assert.equal(result.pages.length, 4);
    assert.equal(result.pages[0].top, 15);
  } finally {
    await browser.close();
  }
});

test('cleanTitle removes the application name', () => {
  assert.equal(cleanTitle('Test - Google Документы'), 'Test');
  assert.equal(cleanTitle('Отчёт - Google Docs'), 'Отчёт');
  assert.equal(cleanTitle('Sheet1 - Google Таблицы'), 'Sheet1');
  assert.equal(cleanTitle('Test'), 'Test');
  assert.equal(cleanTitle(''), '');
});
