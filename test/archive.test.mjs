/**
 * Test of the ZIP writer.
 *
 * The archive is checked with the reference implementation (python zipfile)
 * and with the macOS Archive Utility. The old Info-ZIP "unzip" is not used:
 * it cannot read UTF-8 names.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { archiveName, writeZip } from '../src/archive.mjs';

const run = promisify(execFile);

const PYTHON_CHECK = `
import json, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None, 'corrupt entry'
print(json.dumps({name: z.read(name).decode('utf8') for name in z.namelist()}))
`;

/** Windows ships "python", the unix systems "python3". */
async function runPython(args) {
  for (const command of ['python3', 'python']) {
    try {
      return await run(command, args);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  throw new Error('python is not installed');
}

test('writes an archive that python zipfile can read', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gds-zip-'));
  const archive = join(dir, 'test.zip');

  const entries = [
    { name: 'Test.docx', data: Buffer.from('hello docx') },
    { name: 'TEST Общая папка/test2 Общая папка/report.pdf', data: Buffer.from('%PDF-1.4 fake') },
    { name: 'путь/с пробелами/файл.txt', data: Buffer.from('юникод') },
  ];

  const result = await writeZip(archive, entries);
  assert.equal(result.entries, 3);

  const { stdout } = await runPython(['-c', PYTHON_CHECK, archive]);
  const read = JSON.parse(stdout);

  assert.deepEqual(read['Test.docx'], 'hello docx');
  assert.deepEqual(read['TEST Общая папка/test2 Общая папка/report.pdf'], '%PDF-1.4 fake');
  assert.deepEqual(read['путь/с пробелами/файл.txt'], 'юникод');
});

test('the macOS Archive Utility can extract the archive', { skip: process.platform !== 'darwin' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gds-zip-'));
  const archive = join(dir, 'test.zip');

  await writeZip(archive, [
    { name: 'Test.docx', data: Buffer.from('hello docx') },
    { name: 'TEST Общая папка/report.pdf', data: Buffer.from('%PDF-1.4 fake') },
  ]);

  const target = join(dir, 'out');
  await run('ditto', ['-x', '-k', archive, target]);

  assert.equal(await readFile(join(target, 'Test.docx'), 'utf8'), 'hello docx');
  assert.equal(
    await readFile(join(target, 'TEST Общая папка/report.pdf'), 'utf8'),
    '%PDF-1.4 fake',
  );
});

test('the archive name carries the date', () => {
  const name = archiveName('gdisk', new Date(2026, 11, 7, 14, 32));
  assert.equal(name, 'gdisk-2026-12-07-1432.zip');
});
