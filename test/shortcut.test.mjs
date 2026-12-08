/**
 * Test of the shortcut handling: the export endpoints do not accept the id of
 * a shortcut, only the id of the file behind it.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { idFromUrl } from '../src/links.mjs';

test('the id is taken from every kind of url', () => {
  assert.equal(
    idFromUrl('https://docs.google.com/document/d/ABC123/edit?usp=drive_open'),
    'ABC123',
  );
  assert.equal(
    idFromUrl('https://docs.google.com/spreadsheets/d/XYZ789/edit#gid=0'),
    'XYZ789',
  );
  assert.equal(
    idFromUrl('https://docs.google.com/presentation/d/PPP000/edit'),
    'PPP000',
  );
  assert.equal(
    idFromUrl('https://drive.google.com/file/d/FIL111/view?usp=sharing'),
    'FIL111',
  );
});

test('a url without a document id returns null', () => {
  assert.equal(idFromUrl('https://drive.google.com/drive/folders/FOLDER'), null);
  assert.equal(idFromUrl(''), null);
  assert.equal(idFromUrl(null), null);
});
