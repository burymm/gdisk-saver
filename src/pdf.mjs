/**
 * Turns the captured images of a document into a PDF.
 *
 * The captures are stitched into one strip inside the browser (no image
 * library needed). The sheet of the document is found by its border lines and
 * the horizontal page borders split the strip into the pages of the document,
 * so that one PDF page carries exactly one document page.
 */

/** Runs inside the browser: detects the sheet and the page borders. */
export const DETECT_PAGES_SCRIPT = async (input) => {
  const { images, offsets, width, height, captureHeight } = input;

  const loaded = await Promise.all(
    images.map(
      (src) =>
        new Promise((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error('cannot decode a captured image'));
          image.src = `data:image/png;base64,${src}`;
        }),
    ),
  );

  // A copy at CSS resolution is enough to find the borders.
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  loaded.forEach((image, index) => {
    ctx.drawImage(image, 0, offsets[index], width, captureHeight);
  });

  const { data } = ctx.getImageData(0, 0, width, height);
  const columnCounts = new Array(width).fill(0);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      if (data[i] > 245 && data[i + 1] > 245 && data[i + 2] > 245) continue;
      columnCounts[x] += 1;
    }
  }

  // The borders of the sheet are the columns with ink on almost every row.
  const sorted = columnCounts
    .map((count, x) => ({ x, count }))
    .sort((a, b) => b.count - a.count);
  const first = sorted[0];
  const second = sorted.find((entry) => Math.abs(entry.x - first.x) > width * 0.2);
  if (!first || !second || first.count < height * 0.4) {
    return { ok: false, reason: 'no sheet border found' };
  }

  const left = Math.min(first.x, second.x);
  const right = Math.max(first.x, second.x);

  // The vertical borders of the sheet run from the top to the bottom of a page
  // and are interrupted in the gap between two pages. That gives the pages of
  // the document without being confused by the borders of tables.
  const isInk = (y, x) => {
    const i = (y * width + x) * 4;
    return !(data[i] > 245 && data[i + 1] > 245 && data[i + 2] > 245);
  };

  const pages = [];
  let start = null;
  for (let y = 0; y < height; y += 1) {
    const onSheet =
      isInk(y, left) || isInk(y, left + 1) || isInk(y, left + 2) ||
      (isInk(y, right) && isInk(y, right - 1) && isInk(y, right - 2));
    const both = isInk(y, left) && isInk(y, right);
    const inside = onSheet && both;
    if (inside) {
      if (start === null) start = y;
    } else if (start !== null) {
      pages.push({ top: start, bottom: y - 1 });
      start = null;
    }
  }
  if (start !== null) pages.push({ top: start, bottom: height - 1 });

  const realPages = pages.filter((page) => page.bottom - page.top > 100);
  if (!realPages.length) {
    return { ok: false, reason: 'no page borders found', left, right };
  }

  return { ok: true, left, right, pages: realPages, borders: realPages.map((page) => page.top) };
};

/** Runs inside the browser: renders every page of the document. */
const RENDER_PAGES_SCRIPT = async (input) => {
  const { images, offsets, width, captureHeight, pages, left, right, dpr } = input;

  const loaded = await Promise.all(
    images.map(
      (src) =>
        new Promise((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error('cannot decode a captured image'));
          image.src = `data:image/png;base64,${src}`;
        }),
    ),
  );

  const results = [];
  for (const page of pages) {
    const pageWidth = right - left;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(pageWidth * dpr);
    canvas.height = Math.round((page.bottom - page.top) * dpr);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    loaded.forEach((image, index) => {
      const captureTop = offsets[index];
      const captureBottom = captureTop + captureHeight;
      if (captureBottom < page.top || captureTop > page.bottom) return;

      const sourceTop = Math.max(page.top, captureTop);
      const sourceBottom = Math.min(page.bottom, captureBottom);
      const sourceY = (sourceTop - captureTop) * dpr;
      const sourceHeight = (sourceBottom - sourceTop) * dpr;

      // The sheet starts at "left" inside the capture.
      const sourceX = Math.max(0, left * dpr);
      const sourceWidth = Math.min(image.width - sourceX, pageWidth * dpr);

      ctx.drawImage(
        image,
        sourceX,
        sourceY,
        sourceWidth,
        sourceHeight,
        0,
        Math.round((sourceTop - page.top) * dpr),
        Math.round(sourceWidth),
        Math.round(sourceHeight),
      );
    });

    results.push(canvas.toDataURL('image/png'));
  }

  return results;
};

/**
 * Fallback for documents that are rendered without page borders (draft mode):
 * the ink of the document is cut out and split into sheets of the paper ratio.
 */
const SLICE_PAGES_SCRIPT = async (input) => {
  const { images, offsets, width, height, captureHeight, ratio, padding } = input;

  const loaded = await Promise.all(
    images.map(
      (src) =>
        new Promise((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error('cannot decode a captured image'));
          image.src = `data:image/png;base64,${src}`;
        }),
    ),
  );

  const dpr = loaded[0].width / width;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  loaded.forEach((image, index) => {
    ctx.drawImage(image, 0, offsets[index], width, captureHeight);
  });

  // Bounding box of the ink, columns with almost no ink (scroll bar, rulers)
  // are ignored.
  const { data } = ctx.getImageData(0, 0, width, height);
  const columnCounts = new Array(width).fill(0);
  const rowCounts = new Array(height).fill(0);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      if (data[i] > 245 && data[i + 1] > 245 && data[i + 2] > 245) continue;
      columnCounts[x] += 1;
      rowCounts[y] += 1;
    }
  }

  const columnLimit = Math.max(2, height * 0.0005);
  let left = 0;
  let right = width - 1;
  while (left < width && columnCounts[left] <= columnLimit) left += 1;
  while (right > left && columnCounts[right] <= columnLimit) right -= 1;

  const rowLimit = Math.max(2, width * 0.0005);
  let top = 0;
  let bottom = height - 1;
  while (top < height && rowCounts[top] <= rowLimit) top += 1;
  while (bottom > top && rowCounts[bottom] <= rowLimit) bottom -= 1;

  if (right <= left || bottom <= top) return [];

  const cropWidth = right - left + 1;
  const sheetHeight = Math.round(cropWidth * ratio);
  const pages = [];

  for (let y = top; y <= bottom; y += sheetHeight) {
    const sliceHeight = Math.min(sheetHeight, bottom - y + 1);
    const sheet = document.createElement('canvas');
    sheet.width = cropWidth;
    sheet.height = sliceHeight;
    const sheetCtx = sheet.getContext('2d');
    sheetCtx.fillStyle = '#ffffff';
    sheetCtx.fillRect(0, 0, cropWidth, sliceHeight);
    sheetCtx.drawImage(canvas, left, y, cropWidth, sliceHeight, 0, 0, cropWidth, sliceHeight);
    pages.push(sheet.toDataURL('image/png'));
  }

  return pages;
};

/**
 * Builds a PDF from the captures.
 *
 * @param {import('playwright-core').BrowserContext} context
 * @param {import('playwright-core').Page} page a page of the same browser
 * @param {{images: string[], offsets: number[], width: number, docHeight: number,
 *          captureHeight: number}} capture
 * @param {{paper?: 'A4'|'Letter'}} options
 */
export async function buildPdf(context, page, capture, { paper = 'A4' } = {}) {
  const format = PAPER[paper] || PAPER.A4;
  const work = await context.newPage();
  const cdp = await context.newCDPSession(work);

  try {
    await work.goto('about:blank');

    const detection = await work.evaluate(DETECT_PAGES_SCRIPT, {
      images: capture.images,
      offsets: capture.offsets,
      width: capture.width,
      height: capture.docHeight,
      captureHeight: capture.captureHeight,
    });

    let pages;
    let mode = 'pages';

    if (detection.ok) {
      const dpr = Math.round(
        (await work.evaluate(async (src) => {
          const image = new Image();
          await new Promise((resolve) => {
            image.onload = resolve;
            image.src = `data:image/png;base64,${src}`;
          });
          return image.width;
        }, capture.images[0])) / capture.width,
      );

      pages = await work.evaluate(RENDER_PAGES_SCRIPT, {
        images: capture.images,
        offsets: capture.offsets,
        width: capture.width,
        captureHeight: capture.captureHeight,
        pages: detection.pages,
        left: detection.left,
        right: detection.right,
        dpr,
      });
    } else {
      // No visible page borders: cut the ink into sheets of the paper ratio.
      mode = 'slices';
      pages = await work.evaluate(SLICE_PAGES_SCRIPT, {
        images: capture.images,
        offsets: capture.offsets,
        width: capture.width,
        height: capture.docHeight,
        captureHeight: capture.captureHeight,
        ratio: format.ratio,
        padding: 28,
      });
    }

    if (!pages || !pages.length) throw new Error('The document appears to be empty.');

    await work.setContent(buildHtml(pages, format), { waitUntil: 'load' });
    await work.waitForTimeout(600);

    const { data } = await cdp.send('Page.printToPDF', {
      printBackground: true,
      paperWidth: format.width,
      paperHeight: format.height,
      marginTop: 0,
      marginBottom: 0,
      marginLeft: 0,
      marginRight: 0,
      preferCSSPageSize: true,
    });

    return { pdf: Buffer.from(data, 'base64'), pageCount: pages.length, detection, mode };
  } finally {
    await work.close();
  }
}

export const PAPER = {
  A4: { width: 8.27, height: 11.69, ratio: 11.69 / 8.27 },
  Letter: { width: 8.5, height: 11, ratio: 11 / 8.5 },
};

function buildHtml(pages, format) {
  const images = pages.map((dataUrl) => `<div class="sheet"><img src="${dataUrl}" alt=""></div>`).join('\n');

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
  @page { size: ${format.width}in ${format.height}in; margin: 0; }
  html, body { margin: 0; padding: 0; background: #fff; }
  .sheet { width: 100%; height: ${format.height}in; overflow: hidden; break-after: page; page-break-after: always; }
  .sheet:last-child { break-after: auto; page-break-after: auto; }
  img { display: block; width: 100%; height: 100%; object-fit: fill; }
</style></head><body>${images}</body></html>`;
}
