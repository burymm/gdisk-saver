/**
 * Tests of the binary downloader: streaming to the disk, resuming an
 * interrupted file and the confirmation form of big files.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractConfirmForm, streamToFile } from '../src/binary.mjs';

const PAYLOAD = Buffer.from('0123456789'.repeat(1000));

/** A context stub: the downloader only asks for the cookies. */
const context = {
  cookies: async () => [{ name: 'SID', value: 'test', domain: '127.0.0.1' }],
};

function startServer(handler) {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, base: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

test('streams a file to the disk', async () => {
  const { server, base } = await startServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': PAYLOAD.length });
    res.end(PAYLOAD);
  });

  const dir = await mkdtemp(join(tmpdir(), 'gds-bin-'));
  const destination = join(dir, 'file.bin');

  try {
    const result = await streamToFile(context, { url: `${base}/file`, destination });
    assert.equal(result.bytes, PAYLOAD.length);
    assert.deepEqual(await readFile(destination), PAYLOAD);
  } finally {
    server.close();
  }
});

test('continues an interrupted file with a range request', async () => {
  const requests = [];
  const { server, base } = await startServer((req, res) => {
    requests.push(req.headers.range || null);
    const range = req.headers.range;
    if (!range) {
      res.writeHead(200, { 'content-type': 'application/octet-stream' });
      res.end(PAYLOAD);
      return;
    }
    const start = Number(/bytes=(\d+)-/.exec(range)[1]);
    const chunk = PAYLOAD.subarray(start);
    res.writeHead(206, {
      'content-type': 'application/octet-stream',
      'content-range': `bytes ${start}-${PAYLOAD.length - 1}/${PAYLOAD.length}`,
    });
    res.end(chunk);
  });

  const dir = await mkdtemp(join(tmpdir(), 'gds-bin-'));
  const destination = join(dir, 'file.bin');

  try {
    // a half downloaded file
    const half = PAYLOAD.length / 2;
    await writeFile(destination, PAYLOAD.subarray(0, half));

    const result = await streamToFile(context, { url: `${base}/file`, destination });
    assert.equal(result.bytes, PAYLOAD.length);
    assert.deepEqual(await readFile(destination), PAYLOAD);
    assert.equal(requests[0], `bytes=${half}-`);
  } finally {
    server.close();
  }
});

test('follows the confirmation form of the virus scan warning', async () => {
  let confirmed = false;
  const { server, base } = await startServer((req, res) => {
    if (req.url.startsWith('/confirm')) {
      confirmed = true;
      res.writeHead(200, { 'content-type': 'application/octet-stream' });
      res.end(PAYLOAD);
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(
      '<form id="download-form" action="/confirm" method="get">' +
        '<input name="id" value="ID" /><input name="confirm" value="t" />' +
        '</form>',
    );
  });

  const dir = await mkdtemp(join(tmpdir(), 'gds-bin-'));
  const destination = join(dir, 'file.bin');

  try {
    const result = await streamToFile(context, { url: `${base}/uc?export=download&id=ID`, destination });
    assert.equal(confirmed, true);
    assert.equal(result.bytes, PAYLOAD.length);
  } finally {
    server.close();
  }
});

test('an html answer without a form is an error', async () => {
  const { server, base } = await startServer((req, res) => {
    res.writeHead(403, { 'content-type': 'text/html' });
    res.end('<html>no access</html>');
  });

  const dir = await mkdtemp(join(tmpdir(), 'gds-bin-'));

  try {
    await assert.rejects(
      () => streamToFile(context, { url: `${base}/uc?id=ID`, destination: join(dir, 'f.bin') }),
      /not allowed|HTML/i,
    );
  } finally {
    server.close();
  }
});

test('a range behind the end of the file keeps the file that is on the disk', async () => {
  // The file on the disk belongs to another file of the same name: the
  // answer of the server is 416 and the file must not be touched.
  const { server, base } = await startServer((req, res) => {
    res.writeHead(416, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<html>Requested Range Not Satisfiable</html>');
  });

  const dir = await mkdtemp(join(tmpdir(), 'gds-bin-'));
  const destination = join(dir, 'shared.bin');
  await writeFile(destination, PAYLOAD);

  try {
    const result = await streamToFile(context, { url: `${base}/uc?id=ID`, destination });
    assert.equal(result.bytes, PAYLOAD.length);
    assert.deepEqual(await readFile(destination), PAYLOAD);
  } finally {
    server.close();
  }
});

test('the confirmation form is parsed', () => {
  const form = extractConfirmForm(
    '<form id="download-form" action="/download" method="get">' +
      '<input name="id" value="ID" /><input name="export" value="download" />' +
      '</form>',
  );
  assert.equal(form.url, '/download');
  assert.equal(form.params.get('id'), 'ID');
});
