/**
 * Capturing a Google editor document as images.
 *
 * Documents that only grant "view" access cannot be exported: Google answers
 * 403 on every export endpoint. Their content is nevertheless rendered on
 * canvas tiles, so the page is scrolled and captured piece by piece.
 */

/** Hides everything that overlaps the document area, except the canvases. */
const CLEANUP_SCRIPT = () => {
  const canvases = Array.from(document.querySelectorAll('canvas'));
  const keep = new Set();
  for (const canvas of canvases) {
    let node = canvas;
    while (node) {
      keep.add(node);
      node = node.parentElement;
    }
  }

  const hidden = [];
  for (const element of document.querySelectorAll('body *')) {
    if (keep.has(element)) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) continue;
    const style = getComputedStyle(element);
    if (style.visibility === 'hidden' || style.opacity === '0') continue;
    if (style.position === 'fixed' && rect.top < 0) continue;
    hidden.push(element);
  }

  for (const element of hidden) {
    element.style.setProperty('display', 'none', 'important');
  }
  return hidden.length;
};

/** Finds the element that scrolls the document. */
const FIND_SCROLLER_SCRIPT = () => {
  const preferred = document.querySelector('.kix-appview-editor');
  if (preferred && preferred.scrollHeight > preferred.clientHeight) return preferred;

  let best = null;
  for (const element of document.querySelectorAll('div, main, section')) {
    if (element.scrollHeight <= element.clientHeight + 20) continue;
    if (element.clientHeight < 200) continue;
    if (!best || element.scrollHeight > best.scrollHeight) best = element;
  }
  return best;
};

/**
 * The area that the document covers, used when nothing scrolls.
 *
 * A sheet that fits on the screen has no scrollable container, but its grid
 * is drawn on a canvas: the area of the canvases is the document.
 */
const FIND_AREA_SCRIPT = () => {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;

  for (const canvas of document.querySelectorAll('canvas')) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) continue;
    left = Math.min(left, rect.left);
    top = Math.min(top, rect.top);
    right = Math.max(right, rect.right);
    bottom = Math.max(bottom, rect.bottom);
  }

  if (!Number.isFinite(left)) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
};

export function editorUrl(kind, id) {
  switch (kind) {
    case 'sheet':
      return `https://docs.google.com/spreadsheets/d/${id}/edit`;
    case 'slides':
      return `https://docs.google.com/presentation/d/${id}/edit`;
    default:
      return `https://docs.google.com/document/d/${id}/edit`;
  }
}

/**
 * Scrolls through the document and captures the visible area of every step.
 *
 * @returns {Promise<{images: string[], offsets: number[], width: number,
 *   height: number, docHeight: number, pageHeight: number}>}
 */
export async function captureDocument(context, page, { id, kind = 'doc', viewport }) {
  const cdp = await context.newCDPSession(page);
  if (viewport) await page.setViewportSize(viewport);

  await page.goto(editorUrl(kind, id), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(6000);

  await page.evaluate(CLEANUP_SCRIPT);
  await page.waitForTimeout(1200);

  const hasTiles = await page.evaluate(
    () => document.querySelectorAll('canvas').length,
  );
  if (!hasTiles) {
    throw new Error(
      'The document did not open in the browser. It may be a shortcut to a file ' +
        'that cannot be opened, or a file that is not a Google document.',
    );
  }

  const scrollerHandle = await page.evaluateHandle(FIND_SCROLLER_SCRIPT);
  const scroller = scrollerHandle.asElement();

  // Nothing scrolls: the document fits on the screen, it is captured as one
  // page. That is the case of a short sheet.
  if (!scroller) {
    const area = await page.evaluate(FIND_AREA_SCRIPT);
    if (!area) throw new Error('Could not find the document scroller.');

    const clip = {
      x: Math.max(0, Math.round(area.x)),
      y: Math.max(0, Math.round(area.y)),
      width: Math.round(area.width),
      height: Math.round(area.height),
    };

    const { data } = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false,
      clip: { ...clip, scale: 1 },
    });

    const title = await page.title().catch(() => '');

    return {
      images: [data],
      offsets: [0],
      width: clip.width,
      height: clip.height,
      docHeight: clip.height,
      captureHeight: clip.height,
      pageHeight: clip.height,
      title,
    };
  }

  const metrics = await scroller.evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
    scrollTop: element.scrollTop,
    rect: element.getBoundingClientRect().toJSON(),
  }));

  const clip = {
    x: Math.max(0, Math.round(metrics.rect.x)),
    y: Math.max(0, Math.round(metrics.rect.y)),
    width: Math.round(metrics.rect.width),
    height: Math.round(metrics.clientHeight),
  };

  const maxScroll = Math.max(0, metrics.scrollHeight - metrics.clientHeight);
  const step = Math.max(150, clip.height - 120);
  const images = [];
  const offsets = [];

  let position = 0;
  for (let guard = 0; guard < 400; guard += 1) {
    await scroller.evaluate((element, top) => {
      element.scrollTop = top;
    }, position);
    await page.waitForTimeout(700);

    const actual = await scroller.evaluate((element) => element.scrollTop);
    const { data } = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false,
      clip: { ...clip, scale: 1 },
    });

    images.push(data);
    offsets.push(actual);

    if (actual >= maxScroll - 2) break;
    position = Math.min(actual + step, maxScroll);
  }

  const docHeight = maxScroll + metrics.clientHeight;
  const title = await page.title().catch(() => '');

  return {
    images,
    offsets,
    width: clip.width,
    height: clip.height,
    docHeight,
    captureHeight: metrics.clientHeight,
    pageHeight: metrics.clientHeight,
    title,
  };
}

/** Strips the application name from the title of the document. */
export function cleanTitle(title) {
  return String(title || '')
    .replace(/\s*-\s*Google\s+(Документы|Документ|Таблицы|Презентации|Docs|Sheets|Slides)\s*$/i, '')
    .trim();
}
