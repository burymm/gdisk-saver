/**
 * Integration test of the download pipeline against a local mock server:
 * HTTP request -> header parsing -> file on disk -> manifest entry.
 *
 * Run: node --test test/pipeline.test.mjs
 */

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { downloadUrl } from '../src/download.mjs';
import { appendManifest, saveDownload } from '../src/save.mjs';

const DOCX_BODY = Buffer.from('PKmock docx payload');

function startServer(handler) {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

test('downloads a document, stores it and records it in the manifest', async () => {
  const { server, base } = await startServer((req, res) => {
    if (req.url.includes('/export')) {
      res.writeHead(200, {
        'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'content-disposition': 'attachment; filename="Quarterly Report.docx"',
      });
      res.end(DOCX_BODY);
      return;
    }
    res.writeHead(404).end();
  });

  const context = await chromium.launchPersistentContext(
    await mkdtemp(join(tmpdir(), 'gds-pipe-')),
    { channel: 'chrome', headless: true, viewport: null },
  );

  const outDir = await mkdtemp(join(tmpdir(), 'gds-out-'));

  try {
    const result = await downloadUrl(context, `${base}/document/d/ID/export?format=docx`, {
      kind: 'doc',
      id: 'ID',
      format: 'docx',
    });

    assert.equal(result.size, DOCX_BODY.length);
    assert.equal(result.fileName, 'Quarterly Report.docx');

    const saved = await saveDownload(result, outDir);
    const written = await readFile(saved.path);
    assert.deepEqual(written, DOCX_BODY);

    await appendManifest(outDir, {
      ts: '2026-01-01T00:00:00.000Z',
      id: 'ID',
      kind: 'doc',
      file: saved.fileName,
      path: saved.path,
      bytes: saved.size,
      source: 'https://docs.google.com/document/d/ID/edit',
    });

    const files = await readdir(outDir);
    assert.deepEqual(files.sort(), ['Quarterly Report.docx', '_manifest.jsonl']);

    const manifest = (await readFile(join(outDir, '_manifest.jsonl'), 'utf8')).trim();
    const entry = JSON.parse(manifest);
    assert.equal(entry.id, 'ID');
    assert.equal(entry.kind, 'doc');
    assert.equal(entry.bytes, DOCX_BODY.length);
  } finally {
    await context.close();
    server.close();
  }
});

test('reports a clear error when the server answers with 401', async () => {
  const { server, base } = await startServer((req, res) => {
    res.writeHead(401, { 'content-type': 'text/html' }).end('<html>sign in</html>');
  });

  const context = await chromium.launchPersistentContext(
    await mkdtemp(join(tmpdir(), 'gds-pipe-')),
    { channel: 'chrome', headless: true, viewport: null },
  );

  try {
    await assert.rejects(
      () => downloadUrl(context, `${base}/document/d/ID/export?format=docx`, { kind: 'doc', id: 'ID' }),
      /HTTP 401/,
    );
  } finally {
    await context.close();
    server.close();
  }
});

test('two documents of the same name get their own path', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'gds-out-'));

  const first = await saveDownload(
    { fileName: 'Report.docx', body: Buffer.from('a'), size: 1 },
    outDir,
    ['Folder'],
  );
  const second = await saveDownload(
    { fileName: 'Report.docx', body: Buffer.from('b'), size: 1 },
    outDir,
    ['Folder'],
  );

  assert.notEqual(first.relative, second.relative);

  // The path of the state has to point at the file that was really written.
  for (const saved of [first, second]) {
    assert.equal((await readFile(join(outDir, saved.relative))).toString(), saved === first ? 'a' : 'b');
  }
});

test('follows the confirmation form of large binary files', async () => {
  const { server, base } = await startServer((req, res) => {
    if (req.url.startsWith('/uc')) {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(
        '<form id="download-form" action="/confirm" method="get">' +
          '<input name="id" value="ID" /><input name="confirm" value="t" />' +
          '</form>',
      );
      return;
    }
    if (req.url.startsWith('/confirm')) {
      res.writeHead(200, {
        'content-type': 'application/pdf',
        'content-disposition': 'attachment; filename="report.pdf"',
      });
      res.end(Buffer.from('%PDF-1.4 mock'));
      return;
    }
    res.writeHead(404).end();
  });

  const context = await chromium.launchPersistentContext(
    await mkdtemp(join(tmpdir(), 'gds-pipe-')),
    { channel: 'chrome', headless: true, viewport: null },
  );

  try {
    const result = await downloadUrl(context, `${base}/uc?export=download&id=ID`, {
      kind: 'file',
      id: 'ID',
      binary: true,
    });
    assert.equal(result.fileName, 'report.pdf');
    assert.equal(result.size, Buffer.from('%PDF-1.4 mock').length);
  } finally {
    await context.close();
    server.close();
  }
});
