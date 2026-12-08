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

test('automatically persists unsent text when leaving and lets the reader undo an edit', t => {
  const pathname = '/kien-thuc/rna.html';
  const { window } = new JSDOM('<main><p>RNA làm khuôn cho DNA.</p></main><div id="actions"></div>', {
    url: `https://example.test${pathname}`, pretendToBeVisual: true,
  });
  t.after(() => window.close());
  window.Range.prototype.getBoundingClientRect = () => ({ top: 75, bottom: 95, left: 20 });
  const { document } = window;
  const root = document.querySelector('main');
  const actions = document.getElementById('actions');
  const original = root.innerHTML;
  const saved = () => JSON.parse(window.localStorage.getItem(`sinh-vtk-reading-notes:${pathname}`) ?? '[]');

  function mount() {
    const dispose = initReadingNotes(root, pathname, actions);
    const dialog = document.querySelector('dialog');
    dialog.showModal = () => { dialog.open = true; };
    return { dispose, dialog, input: dialog.querySelector('textarea') };
  }

  const first = mount();
  const range = document.createRange();
  range.selectNodeContents(root.querySelector('p'));
  window.getSelection().addRange(range);
  document.dispatchEvent(new window.Event('selectionchange'));
  document.querySelector('[data-write-note]').click();
  first.input.value = 'Phần đang gõ';
  first.input.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(saved()[0]?.text, 'Phần đang gõ');
  first.input.value += '\nDòng cuối.';
  window.dispatchEvent(new window.PageTransitionEvent('pagehide'));
  assert.equal(saved()[0]?.text, first.input.value);
  const [autoSaved] = saved();

  first.dispose();
  root.innerHTML = original;
  const second = mount();
  assert(root.querySelector('mark.has-note'));
  actions.querySelector('button').click();
  assert.equal(second.dialog.querySelector('ul p').textContent, autoSaved.text);
  second.dialog.querySelector('[data-action="edit"]').click();
  second.input.value = 'Đoạn sửa tạm';
  second.input.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(saved()[0]?.text, 'Đoạn sửa tạm');
  second.dialog.querySelector('[data-cancel-note]').click();
  assert.deepEqual(saved(), [autoSaved]);
});

test('opens legacy notes on another page and links back to the original highlighted text', async t => {
  const site = new URL('https://example.test/Web-Sinh-VTK/');
  const path = new URL('kien-thuc/rna.html', site).pathname;
  const entry = { id: 'old-note', start: 0, quote: 'RNA làm khuôn', before: '', after: ' cho DNA.', text: 'Đọc lại đoạn này.' };
  const saved = JSON.stringify([entry]);
  const key = 'sinh-vtk-reading-notes:';
  const { window } = new JSDOM('<div id="actions"></div>', { url: site.href, pretendToBeVisual: true });
  t.after(() => window.close());
  window.localStorage.setItem(key + path, saved);
  window.localStorage.setItem(key + '/Other/kien-thuc/rna.html', saved);
  window.localStorage.setItem(key + new URL('kien-thuc/dna.html', site).pathname, 'broken json');

  const { fetch, DOMParser } = globalThis;
  t.after(() => Object.assign(globalThis, { fetch, DOMParser }));
  globalThis.DOMParser = window.DOMParser;
  globalThis.fetch = async url => {
    assert.equal(url, new URL('kien-thuc/index.html', site).href);
    return new Response('<main><a class="article-card" href="./rna.html"><h2>RNA</h2></a></main>');
  };

  const actions = window.document.getElementById('actions');
  initReadingNotes(null, null, actions, site);
  const dialog = window.document.querySelector('dialog');
  dialog.showModal = () => { dialog.open = true; };
  actions.querySelector('button').click();
  await new Promise(resolve => window.requestAnimationFrame(resolve));
  assert.deepEqual([...dialog.querySelectorAll('h3')].map(heading => heading.textContent), ['RNA']);
  assert.equal(dialog.querySelector('ul p').textContent, 'Đọc lại đoạn này.');
  const link = dialog.querySelector('a');
  assert.equal(link.pathname, path);
  assert.equal(link.hash, '#ghi-chu-old-note');

  const destination = new JSDOM('<main><h1>RNA</h1><p>RNA làm khuôn cho DNA.</p></main><div id="actions"></div>', {
    url: link.href, pretendToBeVisual: true,
  }).window;
  t.after(() => destination.close());
  destination.localStorage.setItem(key + path, saved);
  let target;
  destination.HTMLElement.prototype.scrollIntoView = function () { target = this; };
  initReadingNotes(destination.document.querySelector('main'), path, destination.document.getElementById('actions'), site);
  await new Promise(resolve => destination.requestAnimationFrame(resolve));
  assert.equal(target.textContent, entry.quote);
  assert.equal(destination.document.activeElement, target);
});
