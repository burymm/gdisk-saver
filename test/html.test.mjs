/**
 * Tests of the html answers of Google: the confirmation form of the big files
 * and the kinds of refusal.
 *
 * Run: node --test test/html.test.mjs
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { HTML_ANSWER, classifyHtml, extractConfirmForm, htmlAnswerError } from '../src/html.mjs';

test('the confirmation form of a big file is found', () => {
  const form = extractConfirmForm(
    '<form id="download-form" action="https://drive.usercontent.google.com/download" method="get">' +
      '<input type="hidden" name="id" value="ID">' +
      '<input type="hidden" name="export" value="download">' +
      '<input type="hidden" name="confirm" value="t">' +
      '</form>',
  );

  assert.equal(form.url, 'https://drive.usercontent.google.com/download');
  assert.equal(form.params.get('id'), 'ID');
  assert.equal(form.params.get('confirm'), 't');
});

test('the attributes of the form may come in any order', () => {
  const form = extractConfirmForm(
    '<form method="get" action="/download" id="download-form">' +
      '<input value="ID" name="id">' +
      '</form>',
  );

  assert.equal(form.url, '/download');
  assert.equal(form.params.get('id'), 'ID');
});

test('a page without a form has no confirmation', () => {
  assert.equal(extractConfirmForm('<html><body>no access</body></html>'), null);
  assert.equal(extractConfirmForm(''), null);
  assert.equal(extractConfirmForm(null), null);
});

test('the kind of the html answer is told apart', () => {
  assert.equal(
    classifyHtml('<html><body>Google Drive - Virus scan warning</body></html>'),
    HTML_ANSWER.FORM,
  );
  assert.equal(
    classifyHtml('<html><body>Sorry, you can not view or download this file at this time</body></html>'),
    HTML_ANSWER.REFUSED,
  );
  assert.equal(
    classifyHtml('<html><body>Quota exceeded. Try again later.</body></html>'),
    HTML_ANSWER.THROTTLED,
  );
  assert.equal(
    classifyHtml('<html><body><a href="https://accounts.google.com/ServiceLogin">Sign in</a></body></html>'),
    HTML_ANSWER.SIGNIN,
  );
});

test('the error of an html answer carries the kind and says what to do', () => {
  const error = htmlAnswerError('<html><body>Quota exceeded</body></html>');
  assert.equal(error.kind, HTML_ANSWER.THROTTLED);
  assert.match(error.message, /slow down/i);

  const refused = htmlAnswerError('<html><body>you can not view or download this file</body></html>');
  assert.equal(refused.kind, HTML_ANSWER.REFUSED);
  assert.match(refused.message, /intercept/i);
});
