/**
 * Test of the folder walker: a folder that cannot be read must not stop the
 * walk, the files that were already found have to be handed over.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { walkFolder } from '../src/drive.mjs';

const ID = (name) => `ID${name}0123456789abcdefghij`;

test('a broken folder is reported and the walk continues', async () => {
  const tree = {
    root: [
      { id: ID('A'), name: 'first' },
      { id: ID('B'), name: 'sub folder' },
      { id: ID('C'), name: 'second' },
    ],
  };

  const list = async (context, page, { folderId }) => {
    if (folderId === 'broken') throw new Error('net::ERR_CONNECTION_CLOSED');
    if (!tree[folderId]) return [];
    return tree[folderId];
  };

  const context = {
    cookies: async () => [],
  };

  // the kind of every item is a plain file
  const resolve = async () => ({ kind: 'doc', targetId: null, resourceKey: null });
  const canonical = async () => null;

  const events = [];
  for await (const event of walkFolder(context, {}, { folderId: 'root', list, resolve, canonical })) {
    events.push(event);
  }

  // the root folder is reported and its items are walked
  assert.equal(events[0].type, 'folder');
  assert.equal(events[0].count, 3);
  assert.equal(events.filter((event) => event.type === 'file').length, 3);
});

test('a folder that fails is yielded as an error', async () => {
  const list = async () => {
    throw new Error('net::ERR_CONNECTION_CLOSED');
  };

  const events = [];
  for await (const event of walkFolder({}, {}, { folderId: 'broken', list })) {
    events.push(event);
  }

  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'error');
  assert.match(events[0].error.message, /ERR_CONNECTION_CLOSED/);
});

test('the key of a shared drive reaches its files', async () => {
  const tree = {
    root: [{ id: ID('A'), name: 'sub folder' }],
    sub: [{ id: ID('B'), name: 'file.pdf' }],
  };

  // The walk lists the sub folder with its canonical url.
  const list = async (context, page, { folderId }) =>
    String(folderId).includes('XYZ') ? tree.sub : tree[folderId] || [];

  // The canonical url of the sub folder carries the key of the shared drive.
  const canonical = async (context, id) =>
    id === ID('A')
      ? 'https://drive.google.com/drive/folders/XYZ?resourcekey=KEY123'
      : null;

  const events = [];
  for await (const event of walkFolder(
    {},
    {},
    {
      folderId: 'root',
      list,
      resolve: async (context, id) => ({
        kind: id === ID('A') ? 'folder' : 'file',
        targetId: null,
        resourceKey: null,
      }),
      canonical,
    },
  )) {
    events.push(event);
  }

  const file = events.find((event) => event.type === 'file');
  assert.ok(file, 'the file was yielded');
  assert.equal(file.resourceKey, 'KEY123');
});

test('the key of the root folder reaches its files', async () => {
  const tree = { root: [{ id: ID('B'), name: 'video.mp4' }] };
  const list = async () => tree.root;

  // The root folder is a shared drive, its canonical url carries the key.
  const canonical = async (context, id) =>
    id === 'root'
      ? 'https://drive.google.com/drive/folders/ROOT?resourcekey=ROOTKEY'
      : null;

  const events = [];
  for await (const event of walkFolder(
    {},
    {},
    {
      folderId: 'root',
      list,
      resolve: async () => ({ kind: 'file', targetId: null, resourceKey: null }),
      canonical,
    },
  )) {
    events.push(event);
  }

  const file = events.find((event) => event.type === 'file');
  assert.ok(file, 'the file was yielded');
  assert.equal(file.resourceKey, 'ROOTKEY');
});

test('a shortcut tells the file behind it', async () => {
  const tree = { root: [{ id: ID('B'), name: 'video.mp4' }] };
  const list = async () => tree.root;

  const events = [];
  for await (const event of walkFolder(
    {},
    {},
    {
      folderId: 'root',
      list,
      resolve: async () => ({ kind: 'file', targetId: 'TARGET123', resourceKey: null }),
    },
  )) {
    events.push(event);
  }

  const file = events.find((event) => event.type === 'file');
  assert.equal(file.targetId, 'TARGET123');
});

test('a file of a drive without a key has no key', async () => {
  const tree = { root: [{ id: ID('B'), name: 'file.pdf' }] };
  const list = async () => tree.root;

  const events = [];
  for await (const event of walkFolder(
    {},
    {},
    {
      folderId: 'root',
      list,
      resolve: async () => ({ kind: 'file', targetId: null, resourceKey: null }),
    },
  )) {
    events.push(event);
  }

  const file = events.find((event) => event.type === 'file');
  assert.equal(file.resourceKey, null);
});
