/**
 * Test of the logger.
 *
 * A missing method (there was no log.error once) killed the whole run while
 * it was reporting an error, so the whole surface is checked here.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLogger, log, logFileName } from '../src/logger.mjs';

const METHODS = ['info', 'step', 'ok', 'warn', 'error', 'err'];

test('the shared logger has every method', () => {
  for (const method of METHODS) {
    assert.equal(typeof log[method], 'function', `log.${method} is missing`);
  }
});

test('every method can be called without a sink', () => {
  const original = log.current;
  log.setSink(null);
  try {
    for (const method of METHODS) {
      assert.doesNotThrow(() => log[method]('a message'));
    }
  } finally {
    log.setSink(original);
  }
});

test('the logger writes a file with timestamps', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gds-log-'));
  const file = join(dir, 'run.log');

  const logger = createLogger({ file, console: false });
  logger.info('a folder with 3 items');
  logger.warn('something went wrong');
  logger.error('it failed');
  logger.close();

  await new Promise((resolve) => setTimeout(resolve, 100));

  const content = await readFile(file, 'utf8');
  const lines = content.trim().split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^\d{4}-\d{2}-\d{2}T[\d:.]+Z INFO {2}a folder with 3 items$/);
  assert.match(lines[1], /WARN {2}something went wrong$/);
  assert.match(lines[2], /ERROR it failed$/);
});

test('the shared logger forwards to the sink', () => {
  const seen = [];
  const original = log.current;
  log.setSink({
    info: (message) => seen.push(['info', message]),
    step: (message) => seen.push(['step', message]),
    ok: (message) => seen.push(['ok', message]),
    warn: (message) => seen.push(['warn', message]),
    error: (message) => seen.push(['error', message]),
  });
  try {
    log.info('one');
    log.error('two');
    log.err('three');
  } finally {
    log.setSink(original);
  }
  assert.deepEqual(seen, [
    ['info', 'one'],
    ['error', 'two'],
    ['error', 'three'],
  ]);
});

test('the name of the log file carries the date', () => {
  assert.equal(logFileName('gdisk', new Date(2026, 11, 8, 17, 53, 55)), 'gdisk-2026-12-08-175355.log');
});
