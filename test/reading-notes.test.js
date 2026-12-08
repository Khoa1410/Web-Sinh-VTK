import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { initReadingNotes, locateNote } from '../web/src/library/reading-notes.js';
import { readSearchBlocks } from '../web/src/library/search-target.js';

test('finds a moved highlight and avoids guessing between identical quotes', () => {
  const anchor = { start: 4, quote: 'RNA', before: 'Bản ', after: ' làm khuôn' };
  assert.equal(locateNote('Bản RNA làm khuôn', anchor), 4);
  assert.equal(locateNote('RNA được đọc. Bản RNA làm khuôn', anchor), 18);
  assert.equal(locateNote('RNA và RNA', anchor), -1);
});

test('highlights across inline links and shares editable notes with the comparison reader', t => {
  const { window } = new JSDOM(`
    <main><article id="full"><h1>RNA</h1><p>Thông tin từ <a href="./rna.html">RNA</a> làm khuôn.</p></article></main>
    <div id="actions"></div><div id="compare-actions"></div>
  `, { url: 'https://example.test/kien-thuc/rna.html', pretendToBeVisual: true });
  t.after(() => window.close());
  window.Range.prototype.getBoundingClientRect = () => ({ top: 75, bottom: 95, left: 20 });
  const { document } = window;
  const root = document.getElementById('full');
  const actions = document.getElementById('actions');
  const copy = root.cloneNode(true);
  const blocks = () => readSearchBlocks(document).map(({ text }) => text);
  const before = blocks();
  const pathname = '/kien-thuc/rna.html';
  const dispose = initReadingNotes(root, pathname, actions);
  const dialog = document.querySelector('dialog');
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };

  const range = document.createRange();
  range.setStart(root.querySelector('p').firstChild, 0);
  range.setEnd(root.querySelector('a').firstChild, 3);
  const selection = window.getSelection();
  selection.addRange(range);
  document.dispatchEvent(new window.Event('selectionchange'));
  const toolbar = document.querySelector('.reading-selection-tools');
  assert.equal(toolbar.hidden, false);
  toolbar.querySelector('[data-highlight]').click();
  assert.equal(Array.from(root.querySelectorAll('mark'), mark => mark.textContent).join(''), 'Thông tin từ RNA');
  assert.equal(root.querySelector('a').getAttribute('href'), './rna.html');
  assert.deepEqual(blocks(), before);

  actions.querySelector('button').click();
  dialog.querySelector('[data-action="edit"]').click();
  const editor = dialog.querySelector('.reading-note-editor');
  editor.querySelector('textarea').value = 'Nhớ: RNA là khuôn.';
  editor.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  assert.match(dialog.querySelector('ul p').textContent, /RNA là khuôn/u);
  assert(root.querySelector('mark.has-note'));
  dispose();

  const mounted = document.createElement('div');
  mounted.append(...copy.childNodes);
  document.body.append(mounted);
  initReadingNotes(mounted, pathname, document.getElementById('compare-actions'));
  assert(mounted.querySelector('mark.has-note'));
  const copiedDialog = document.querySelector('dialog');
  copiedDialog.showModal = () => { copiedDialog.open = true; };
  document.querySelector('#compare-actions button').click();
  assert.match(copiedDialog.querySelector('ul p').textContent, /RNA là khuôn/u);
  copiedDialog.querySelector('[data-action="remove"]').click();
  assert.equal(mounted.querySelector('mark'), null);
  assert.equal(JSON.parse(window.localStorage.getItem('sinh-vtk-reading-notes:' + pathname)).length, 0);
});
