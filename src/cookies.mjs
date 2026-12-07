/**
 * Cookie import: the fallback for accounts where Google refuses the sign-in in
 * an automated browser. The user exports the cookies of a normal browser and
 * the script replays them through the same HTTP session.
 */

/**
 * Parses a cookie export.
 *
 * Supported formats:
 *  - Netscape cookies.txt (the export of the "Get cookies.txt LOCALLY" extension)
 *  - a raw `Cookie:` header value: `SSID=abc; SID=def`
 */
export function parseCookies(content) {
  const text = String(content || '');
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);

  const netscape = lines.some((line) => line.includes('\t') && !line.startsWith('#'));
  if (netscape) return parseNetscape(lines);

  const pairs = [];
  for (const line of lines) {
    if (line.startsWith('#')) continue;
    for (const chunk of line.split(';')) {
      const index = chunk.indexOf('=');
      if (index <= 0) continue;
      pairs.push([chunk.slice(0, index).trim(), chunk.slice(index + 1).trim()]);
    }
  }
  return pairs.map(([name, value]) => ({
    name,
    value,
    domain: '.google.com',
    path: '/',
    secure: true,
    httpOnly: false,
    expires: -1,
  }));
}

function parseNetscape(lines) {
  const cookies = [];

  for (const line of lines) {
    let row = line;
    let httpOnly = false;

    if (row.startsWith('#HttpOnly_')) {
      httpOnly = true;
      row = row.slice('#HttpOnly_'.length);
    } else if (row.startsWith('#')) {
      continue;
    }

    const parts = row.split('\t');
    if (parts.length < 7) continue;

    const [domain, , path, secure, expires, name, ...rest] = parts;
    const value = rest.join('\t');
    if (!name) continue;

    const expiresNumber = Number(expires);
    cookies.push({
      name,
      value,
      domain: domain || '.google.com',
      path: path || '/',
      secure: String(secure).toUpperCase() === 'TRUE',
      httpOnly,
      expires: Number.isFinite(expiresNumber) && expiresNumber > 0 ? expiresNumber : -1,
    });
  }

  return cookies;
}

/** Injects the cookies into the browser context. */
export async function applyCookies(context, cookies) {
  if (!cookies.length) throw new Error('No cookies found in the file.');
  await context.addCookies(cookies);
  return cookies.length;
}
