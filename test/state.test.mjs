/**
 * Tests of the state file: a repeated run has to skip what is already on the
 * disk and download again what is incomplete.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claimPath, isDownloaded, loadState, remember, saveState } from '../src/state.mjs';

test('the state survives a save and a load', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gds-state-'));
  const path = join(dir, 'state.json');

  const state = await loadState(path);
  assert.deepEqual(state.files, {});

  remember(state, 'ID1', { path: 'folder/file.pdf', size: 1234, name: 'file.pdf' });
  await saveState(path, state);

  const loaded = await loadState(path);
  assert.equal(loaded.files.ID1.size, 1234);
  assert.equal(loaded.files.ID1.path, 'folder/file.pdf');
  assert.ok(loaded.files.ID1.at);
});

test('a broken state file does not break the run', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gds-state-'));
  const path = join(dir, 'state.json');
  await writeFile(path, '{not json');

  const state = await loadState(path);
  assert.deepEqual(state.files, {});
});

test('a document counts as downloaded only when the size matches', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gds-out-'));
  const state = { version: 1, files: {} };

  remember(state, 'ID1', { path: 'file.bin', size: 10 });
  await writeFile(join(dir, 'file.bin'), '0123456789');

  assert.equal(await isDownloaded(state, 'ID1', dir), true);

  // a truncated file has to be downloaded again
  await writeFile(join(dir, 'file.bin'), '01234');
  assert.equal(await isDownloaded(state, 'ID1', dir), false);

  // a missing file has to be downloaded again
  await writeFile(join(dir, 'file.bin'), '');
  assert.equal(await isDownloaded(state, 'ID1', dir), false);
});

test('an unknown document is never skipped', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gds-out-'));
  const state = { version: 1, files: {} };
  assert.equal(await isDownloaded(state, 'ID1', dir), false);
});

test('two files of the same name get different paths', () => {
  const state = { version: 1, files: {} };
  const claims = new Map();

  const first = claimPath(state, claims, 'ID1', ['folder'], 'Декларация.pdf PDF');
  const second = claimPath(state, claims, 'ID2', ['folder'], 'Декларация.pdf PDF');

  assert.notEqual(first, second);
});

test('the path of a file stays the same over the runs', () => {
  const state = { version: 1, files: {} };
  const claims = new Map();

  const first = claimPath(state, claims, 'ID1', ['folder'], 'file.pdf');
  const second = claimPath(state, claims, 'ID2', ['folder'], 'file.pdf');

  // the second run reads the paths of the first one
  const nextState = { version: 1, files: JSON.parse(JSON.stringify(state.files)) };
  const nextClaims = new Map();

  assert.equal(claimPath(nextState, nextClaims, 'ID1', ['folder'], 'file.pdf'), first);
  assert.equal(claimPath(nextState, nextClaims, 'ID2', ['folder'], 'file.pdf'), second);
});

test('a reserved path is not given to another file', () => {
  const state = { version: 1, files: {} };
  const claims = new Map();

  const first = claimPath(state, claims, 'ID1', ['folder'], 'file.pdf');
  const second = claimPath(state, claims, 'ID2', ['folder'], 'file.pdf');

  assert.notEqual(first, second);
  assert.equal(claims.get('ID1'), first);
  assert.equal(claims.get('ID2'), second);
});
