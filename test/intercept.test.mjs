/**
 * Tests of the interception of the files that cannot be downloaded.
 *
 * The preview of Drive asks for the bytes of the file, and the tool saves the
 * answer. The bytes come from different hosts, and the preview asks for the
 * pictures of the page as well, so the wanted media has to be picked out.
 *
 * Run: node --test test/intercept.test.mjs
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { mediaHost, pickMedia } from '../src/intercept.mjs';

test('the hosts of the media of Google are known', () => {
  // the pictures of a preview
  assert.equal(mediaHost('https://lh3.googleusercontent.com/thumbnail.png'), true);
  assert.equal(mediaHost('https://doc-00-abc-docs.googleusercontent.com/x'), true);
  // the videos are streamed from here, they must not be missed
  assert.equal(mediaHost('https://drive.usercontent.google.com/video?id=ABC'), true);
  assert.equal(mediaHost('https://drive.usercontent.google.com/videoplayback?id=ABC'), true);
  // the direct downloads
  assert.equal(mediaHost('https://drive.google.com/uc?export=download&id=ABC'), true);
  // nothing else
  assert.equal(mediaHost('https://example.com/photo.png'), false);
  assert.equal(mediaHost('https://drive.google.com/drive/folders/ID'), false);
});

test('the wanted media is picked out of the answers of the preview', () => {
  const found = [
    { url: 'https://lh3.googleusercontent.com/thumb.png', type: 'image/png', length: 100 },
    { url: 'https://drive.usercontent.google.com/videoplayback?id=ID', type: 'video/mp4', length: 5000 },
  ];

  assert.equal(pickMedia(found, 'video').type, 'video/mp4');
  assert.equal(pickMedia(found, 'image').type, 'image/png');
});

test('the biggest answer wins when the type is not known', () => {
  const found = [
    { url: 'a', type: 'image/png', length: 100 },
    { url: 'b', type: 'video/mp4', length: 5000 },
  ];

  assert.equal(pickMedia(found, null).url, 'b');
});

test('the wanted type is used even when it is the smaller answer', () => {
  const found = [
    { url: 'big-picture', type: 'image/png', length: 9000 },
    { url: 'the-video', type: 'video/mp4', length: 5000 },
  ];

  assert.equal(pickMedia(found, 'video').url, 'the-video');
});

test('without an answer nothing is picked', () => {
  assert.equal(pickMedia([], 'video'), null);
});
