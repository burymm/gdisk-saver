/**
 * The html pages that Google answers with instead of a file.
 *
 * Four of them are common:
 *
 *  - the confirmation form of the big files ("virus scan warning"): the form
 *    has to be sent once, the file comes with the answer;
 *  - the refusal: the owner of the file disabled the download. The page has
 *    no form, but the preview of the file still loads the bytes;
 *  - the throttle: Google asks to slow down, the answer comes back after a
 *    short wait;
 *  - the sign-in: the session is gone and Google asks to sign in again.
 *
 * The kind of the answer decides what the tool does with it, so it is
 * detected here and not in the callers.
 */

export const HTML_ANSWER = {
  FORM: 'form',
  REFUSED: 'refused',
  THROTTLED: 'throttled',
  SIGNIN: 'signin',
  UNKNOWN: 'unknown',
};

const MESSAGES = {
  [HTML_ANSWER.REFUSED]:
    'the download is not allowed (the owner of the file disabled it - the preview of the file can still be saved with --intercept)',
  [HTML_ANSWER.THROTTLED]: 'Google asked to slow down (too many requests)',
  [HTML_ANSWER.SIGNIN]: 'the Google session is gone, sign in again',
  [HTML_ANSWER.UNKNOWN]: 'the download is not allowed (an html page came instead of the file)',
  [HTML_ANSWER.FORM]: 'the download is not allowed (an html page came instead of the file)',
};

/** Reads one attribute of a html tag. */
function attribute(tag, name) {
  const match = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag);
  if (!match) return null;
  return match[2] !== undefined ? match[2] : match[3];
}

/**
 * Extracts the target of the "virus scan warning" download form, if present.
 *
 * The attributes of the form come in any order, so they are read one by one.
 * The form of the warning carries the id "download-form"; the pages that do
 * not have it are recognised by their action and their hidden fields.
 */
export function extractConfirmForm(html) {
  const text = String(html || '');
  const forms = [...text.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)];

  const candidates = [];
  for (const form of forms) {
    const [, attributes, body] = form;
    const action = attribute(attributes, 'action');
    if (!action) continue;

    const params = new URLSearchParams();
    for (const input of body.matchAll(/<input\b[^>]*>/gi)) {
      const name = attribute(input[0], 'name');
      if (!name) continue;
      params.set(name, attribute(input[0], 'value') ?? '');
    }

    const url = action.replace(/&amp;/g, '&');
    if (attribute(attributes, 'id') === 'download-form') return { url, params };

    // The id is missing on some pages: the action and the fields tell them
    // apart from the other forms of the page.
    if (/\/download/i.test(action) && params.has('id')) candidates.push({ url, params });
  }

  return candidates[0] || null;
}

/** The title of a html page, the first thing that tells what it is about. */
export function htmlTitle(html) {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html || ''));
  return match ? match[1].replace(/\s+/g, ' ').trim() : null;
}

/** Tells what kind of html answer Google sent. */
export function classifyHtml(html) {
  const text = String(html || '').slice(0, 8000).toLowerCase();
  const title = (htmlTitle(html) || '').toLowerCase();

  if (/quota exceeded|too many requests|try again later|rate limit|error 429/.test(text)) {
    return HTML_ANSWER.THROTTLED;
  }

  if (/virus scan|scan this file|can't scan|cannot scan|google drive - virus/.test(text)) {
    return HTML_ANSWER.FORM;
  }

  if (/accounts\.google\.com|service login|sign in to continue|signin/.test(text)) {
    return HTML_ANSWER.SIGNIN;
  }

  if (
    /you can(?:'?t| not) view or download|you do(?:n't| not) have access|not have permission|request access|no access|permission denied|forbidden/i.test(
      text,
    )
  ) {
    return HTML_ANSWER.REFUSED;
  }

  if (/quota/.test(title)) return HTML_ANSWER.THROTTLED;

  return HTML_ANSWER.UNKNOWN;
}

/**
 * The error of a download that got an html page instead of the file.
 *
 * The kind of the answer is kept on the error, the callers decide whether it
 * is worth another try.
 */
export function htmlAnswerError(html) {
  const kind = classifyHtml(html);
  const error = new Error(MESSAGES[kind] || MESSAGES[HTML_ANSWER.UNKNOWN]);
  error.kind = kind;
  error.html = html;
  return error;
}
