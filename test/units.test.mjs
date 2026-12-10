/**
 * Unit tests for the pure helpers (no browser required).
 * Run: node --test test/
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { PassThrough } from 'node:stream';
import { parseCookies } from '../src/cookies.mjs';
import { KIND, NATIVE_FORMAT, binaryDownloadUrl, exportUrl, parseLink, resourceKeyFrom } from '../src/links.mjs';
import { createPrompter, fileNameFromDisposition, safeFileName, uniquePath } from '../src/util.mjs';

test('parseLink understands every supported link shape', () => {
  const cases = [
    ['https://docs.google.com/document/d/TESTDOCID0123456789ABCDEFGHIJKL/edit?tab=t.0', KIND.DOC],
    ['https://docs.google.com/document/d/TESTDOCID0123456789ABCDEFGHIJKL/edit?usp=sharing', KIND.DOC],
    ['https://docs.google.com/spreadsheets/d/TESTDOCID0123456789ABCDEFGHIJKL/edit', KIND.SHEET],
    ['https://docs.google.com/presentation/d/TESTDOCID0123456789ABCDEFGHIJKL/edit', KIND.SLIDES],
    ['https://drive.google.com/file/d/TESTDOCID0123456789ABCDEFGHIJKL/view?usp=sharing', KIND.FILE],
    ['https://drive.google.com/drive/folders/TESTDOCID0123456789ABCDEFGHIJKL', KIND.FOLDER],
    ['https://drive.google.com/drive/u/0/folders/TESTDOCID0123456789ABCDEFGHIJKL?usp=sharing', KIND.FOLDER],
  ];
  for (const [link, kind] of cases) {
    const parsed = parseLink(link);
    assert.equal(parsed.kind, kind, link);
    assert.equal(parsed.id, 'TESTDOCID0123456789ABCDEFGHIJKL', link);
  }
});

test('parseLink accepts a bare id and rejects garbage', () => {
  assert.equal(parseLink('TESTDOCID0123456789ABCDEFGHIJKL').kind, KIND.UNKNOWN);
  assert.equal(parseLink('https://example.com/file').id, null);
  assert.equal(parseLink('').id, null);
});

test('native formats match the Google Drive storage formats', () => {
  assert.equal(NATIVE_FORMAT[KIND.DOC], 'docx');
  assert.equal(NATIVE_FORMAT[KIND.SHEET], 'xlsx');
  assert.equal(NATIVE_FORMAT[KIND.SLIDES], 'pptx');
  assert.equal(NATIVE_FORMAT[KIND.FILE], null);
});

test('exportUrl builds the right endpoint', () => {
  assert.equal(
    exportUrl(KIND.DOC, 'ID', 'docx'),
    'https://docs.google.com/document/d/ID/export?format=docx',
  );
  assert.equal(
    exportUrl(KIND.SHEET, 'ID', 'xlsx'),
    'https://docs.google.com/spreadsheets/d/ID/export?format=xlsx',
  );
  assert.equal(
    exportUrl(KIND.SLIDES, 'ID', 'pptx'),
    'https://docs.google.com/presentation/d/ID/export?format=pptx',
  );
});

test('the key of a shared drive is carried into the download url', () => {
  assert.equal(
    binaryDownloadUrl('ID'),
    'https://drive.google.com/uc?export=download&id=ID',
  );
  assert.equal(
    binaryDownloadUrl('ID', 'KEY'),
    'https://drive.google.com/uc?export=download&id=ID&resourcekey=KEY',
  );
});

test('the key is read out of a url', () => {
  assert.equal(
    resourceKeyFrom('https://drive.google.com/drive/folders/XYZ?resourcekey=KEY123'),
    'KEY123',
  );
  assert.equal(
    resourceKeyFrom('https://drive.google.com/drive/folders/XYZ?usp=drive_link'),
    null,
  );
  assert.equal(resourceKeyFrom(null), null);
});

test('fileNameFromDisposition handles plain and RFC 5987 headers', () => {
  assert.equal(fileNameFromDisposition('attachment; filename="Report.docx"'), 'Report.docx');
  assert.equal(
    fileNameFromDisposition("attachment; filename*=UTF-8''%D0%9E%D1%82%D1%87%D0%B5%D1%82.docx"),
    'Отчет.docx',
  );
  // the encoded name wins, it carries the real characters
  assert.equal(
    fileNameFromDisposition(
      'attachment; filename="a b.mp4"; filename*=UTF-8\'\'%D0%92%D0%B0%D0%BA%D1%80%D1%8B%D1%82%D0%B5%D0%BC.mp4',
    ),
    'Вакрытем.mp4',
  );
  assert.equal(fileNameFromDisposition(null), null);
});

test('safeFileName strips control characters and path separators', () => {
  assert.equal(safeFileName('a/b:c*d?e"f<g>h|i'), 'a_b_c_d_e_f_g_h_i');
  assert.equal(safeFileName('  spaced  name  '), 'spaced name');
  assert.equal(safeFileName(''), 'document');
});

test('uniquePath never overwrites an existing file', async () => {
  const { mkdtemp, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');

  const dir = await mkdtemp(join(tmpdir(), 'gds-test-'));
  const first = await uniquePath(dir, 'doc.docx');
  await writeFile(first, 'x');
  const second = await uniquePath(dir, 'doc.docx');
  assert.notEqual(first, second);
  assert.match(second, /doc \(2\)\.docx$/);
});

test('the prompter keeps lines that arrive before the question is asked', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const prompter = createPrompter({ input, output });
  input.write('first\nsecond\n');

  assert.equal(await prompter.question('> '), 'first');
  assert.equal(await prompter.question('> '), 'second');

  input.end();
  prompter.close();
});

test('the prompter reports the end of the input', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const prompter = createPrompter({ input, output });
  input.end();
  assert.equal(await prompter.question('> '), null);
  prompter.close();
});

test('parses a netscape cookies.txt export', () => {
  const content = [
    '# Netscape HTTP Cookie File',
    '#HttpOnly_.google.com\tTRUE\t/\tTRUE\t1767225600\tSSID\tsecret-ssid',
    '.google.com\tTRUE\t/\tTRUE\t0\tSID\tplain-sid',
  ].join('\n');

  const cookies = parseCookies(content);
  assert.equal(cookies.length, 2);

  const [ssid, sid] = cookies;
  assert.equal(ssid.name, 'SSID');
  assert.equal(ssid.value, 'secret-ssid');
  assert.equal(ssid.domain, '.google.com');
  assert.equal(ssid.path, '/');
  assert.equal(ssid.secure, true);
  assert.equal(ssid.httpOnly, true);
  assert.equal(ssid.expires, 1767225600);

  assert.equal(sid.name, 'SID');
  assert.equal(sid.httpOnly, false);
  assert.equal(sid.expires, -1);
});

test('parses a raw cookie header', () => {
  const cookies = parseCookies('SSID=abc; SID=def; HSID=ghi');
  assert.equal(cookies.length, 3);
  assert.deepEqual(
    cookies.map((cookie) => cookie.name),
    ['SSID', 'SID', 'HSID'],
  );
  assert.equal(cookies[0].domain, '.google.com');
  assert.equal(cookies[1].value, 'def');
});
