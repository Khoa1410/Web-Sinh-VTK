import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { initNavigation, pageDirection } from '../web/src/navigation.js';
import { initCompare } from '../web/src/compare.js';
import { initArticleToc } from '../web/src/library/article-toc.js';
import { readSearchBlocks } from '../web/src/library/search-target.js';

const site = new URL('https://example.test/Web-Sinh-VTK/');

test('points forward into deeper pages and back toward their parent across the site', () => {
  for (const [from, to, expected] of [
    ['index.html', 'kien-thuc/index.html', 'forward'],
    ['kien-thuc/', 'kien-thuc/rna.html', 'forward'],
    ['kien-thuc/rna.html#cau-tao', 'kien-thuc/index.html', 'back'],
    ['kien-thuc/index.html', 'index.html#kien-thuc', 'back'],
    ['index.html#chu-de', 'bai-viet/phien-ma-nguoc.html', 'forward'],
    ['bai-viet/phien-ma-nguoc.html', 'index.html#chu-de', 'back'],
    ['index.html#gioi-thieu', 'gioi-thieu/thanh-vien.html', 'forward'],
    ['gioi-thieu/thanh-vien.html', 'index.html#gioi-thieu', 'back'],
    ['kien-thuc/rna.html', 'kien-thuc/dna.html', 'forward'],
    ['kien-thuc/rna.html#cau-tao', 'kien-thuc/rna.html#cac-loai-rna', null],
    ['index.html', './#chu-de', null],
    ['/other-project/index.html', 'index.html', null],
    ['https://example.org/index.html', 'index.html', null],
  ]) {
    assert.equal(pageDirection(from, to, site), expected, `${from} → ${to}`);
  }
  assert.equal(pageDirection('kien-thuc/rna.html', 'kien-thuc/dna.html', site, -1), 'back');
});

test('registers the navigation script before the first render on every page', async () => {
  const root = new URL('../web/', import.meta.url);
  const pages = (await readdir(root, { recursive: true })).filter(path => path.endsWith('.html'));
  for (const page of pages) {
    const url = new URL(page, root);
    const html = await readFile(url, 'utf8');
    const entry = html.match(/<script type="module" src="([^"]*\/navigation\.js)" blocking="render"><\/script>/u);
    assert(entry, page);
    assert.equal(new URL(entry[1], url).href, new URL('src/navigation.js', root).href, page);
  }
});

test('compares two actual lessons and keeps selections and scroll positions independent', async t => {
  const root = new URL('../web/', import.meta.url);
  const source = await readFile(new URL('so-sanh.html', root), 'utf8');
  const { window: view } = new JSDOM(source, { url: new URL('so-sanh.html?trai=rna&phai=dna', site) });
  t.after(() => view.close());
  const { document } = view;

  const originals = { DOMParser: globalThis.DOMParser, fetch: globalThis.fetch };
  t.after(() => Object.assign(globalThis, originals));
  globalThis.DOMParser = view.DOMParser;
  const requests = [];
  let releaseEnzyme;
  const enzyme = new Promise(resolve => { releaseEnzyme = resolve; });
  globalThis.fetch = async path => {
    requests.push(path);
    if (path === './kien-thuc/enzyme.html') await enzyme;
    return new Response(await readFile(new URL(path, root), 'utf8'));
  };

  await initCompare(document);
  assert.deepEqual(requests, ['./kien-thuc/index.html', './kien-thuc/rna.html', './kien-thuc/dna.html']);
  const readings = [...document.querySelectorAll('.compare-reading')];
  const panels = [...document.querySelectorAll('.compare-pane')];
  const left = document.getElementById('compare-choice-left');
  const right = document.getElementById('compare-choice-right');
  assert.deepEqual(readings.map(reading => reading.querySelector('h1').textContent), ['RNA', 'DNA']);
  assert.equal(left.options.length, 15);
  assert(left.querySelector('option[value="dna"]').disabled);
  assert(right.querySelector('option[value="rna"]').disabled);
  assert(document.getElementById('compare-reading-left-sources-title'));
  assert(document.getElementById('compare-reading-right-sources-title'));
  const crosslink = readings[1].querySelector('.article-crosslink');
  assert.equal(crosslink.href, new URL('bai-viet/y-nghia-phien-ma-nguoc.html#y-nghia-cua-cdna', site).href);

  assert.deepEqual(panels.map(panel => panel.hidden), [false, false]);
  readings[1].scrollTop = 120;

  const choose = value => { left.value = value; left.dispatchEvent(new view.Event('change')); };
  choose('enzyme');
  choose('primer');
  for (let i = 0; !readings[0].querySelector('h1') && i < 50; i++) await delay(5);
  assert.equal(readings[0].querySelector('h1').textContent, 'Primer');
  releaseEnzyme();
  await delay(20);
  assert.equal(readings[0].querySelector('h1').textContent, 'Primer');
  assert.equal(readings[1].querySelector('h1').textContent, 'DNA');
  assert.equal(readings[1].scrollTop, 120);
  assert.equal(new URL(document.URL).search, '?trai=primer&phai=dna');
});

test('builds the article outline, updates the active link and leaves search positions intact', async t => {
  const { window } = new JSDOM(`
    <header class="site-header"></header>
    <main class="article-document"><article>
      <header><h1>Bài đọc</h1></header>
      <section><h2 id="muc-cu">1. Phần một</h2><h3>a. Khái niệm</h3><p>Đoạn đầu.</p></section>
      <section><h2>2. Phần hai</h2><h3>a. Khái niệm</h3><p>Đoạn cuối.</p></section>
    </article></main>
  `, { url: new URL('bai-viet/vi-du.html', site), pretendToBeVisual: true });
  t.after(() => window.close());
  const { document } = window;
  const main = document.querySelector('main');
  const blocksBefore = readSearchBlocks(document).map(({ text, label }) => [text, label]);
  initArticleToc(main);
  initArticleToc(main);
  assert.equal(main.querySelectorAll('.article-toc').length, 1);
  assert.deepEqual(readSearchBlocks(document).map(({ text, label }) => [text, label]), blocksBefore);
  const nav = main.querySelector('.article-toc');
  const links = [...nav.querySelectorAll('a')];
  assert.deepEqual(links.map(link => link.hash), ['#muc-cu', '#khai-niem', '#phan-hai', '#khai-niem-2']);
  assert.equal(nav.querySelectorAll('.article-toc-list > li > ul > li').length, 2);
  nav.getBoundingClientRect = () => ({ bottom: 100 });
  let positions = [110, 280, 420, 560];
  for (const [index, link] of links.entries()) {
    document.getElementById(link.hash.slice(1)).getBoundingClientRect = () => ({ top: positions[index] });
  }
  const nextFrame = () => new Promise(resolve => window.requestAnimationFrame(resolve));
  await nextFrame();
  assert.equal(nav.querySelector('[aria-current]'), links[0]);

  positions = [-250, -80, 105, 230];
  window.dispatchEvent(new window.Event('scroll'));
  await nextFrame();
  assert.equal(nav.querySelector('[aria-current]'), links[2]);
  assert.equal(nav.querySelector('.article-toc-current').textContent, '2. Phần hai');

  const details = nav.querySelector('details');
  details.open = true;
  links[3].click();
  assert.equal(details.open, false);
  await delay(0);
  assert.equal(window.location.hash, '#khai-niem-2');
});

test('chooses the proper direction for a native history traversal between pages on the same level', (t) => {
  const to = new URL('kien-thuc/dna.html', site).href;
  const from = new URL('kien-thuc/rna.html', site).href;
  const { window: view } = new JSDOM('<main>Bài đọc</main>', { url: to });
  t.after(() => view.close());
  view.CSSViewTransitionRule = class {};
  view.navigation = { activation: { navigationType: 'push', from: { url: from, index: 2 }, entry: { url: to, index: 3 } } };
  initNavigation(view.document, site);
  assert.equal(view.document.documentElement.dataset.pageDirection, 'forward');

  view.navigation.activation = { navigationType: 'traverse', from: { url: from, index: 4 }, entry: { url: to, index: 3 } };
  const event = new view.Event('pagereveal');
  Object.defineProperty(event, 'viewTransition', { value: {} });
  view.dispatchEvent(event);
  assert.equal(view.document.documentElement.dataset.pageDirection, 'back');
});

test('keeps a backward slide for restored pages even without native navigation information', (t) => {
  const to = new URL('kien-thuc/dna.html', site).href;
  const from = new URL('kien-thuc/rna.html', site).href;
  const { window: view } = new JSDOM('<main>Bài đọc</main>', { url: to, referrer: from });
  t.after(() => view.close());
  view.history.replaceState({ sinhVtkPageStep: 2, searchQuery: 'RNA' }, '');
  initNavigation(view.document, site);
  assert.equal(view.document.documentElement.dataset.pageDirection, 'forward');
  assert.equal(view.history.state.searchQuery, 'RNA');

  view.sessionStorage.setItem('sinh-vtk-last-page:/Web-Sinh-VTK/', JSON.stringify({ url: from, step: 3 }));
  view.dispatchEvent(new view.PageTransitionEvent('pageshow', { persisted: true }));
  assert.equal(view.document.documentElement.dataset.pageDirection, 'back');
});

test('uses the outgoing page entry on restores even when the browser reports an older activation', (t) => {
  const home = new URL('index.html', site).href;
  const knowledge = new URL('kien-thuc/index.html', site).href;
  const { window: view } = new JSDOM('<main>Kiến thức</main>', { url: knowledge, referrer: home });
  t.after(() => view.close());
  view.navigation = { activation: { navigationType: 'push', from: { url: home, index: 1 }, entry: { url: knowledge, index: 2 } } };
  initNavigation(view.document, site);
  assert.equal(view.document.documentElement.dataset.pageDirection, 'forward');

  const key = 'sinh-vtk-last-page:/Web-Sinh-VTK/';
  view.dispatchEvent(new view.PageTransitionEvent('pagehide'));
  const { url, step } = JSON.parse(view.sessionStorage.getItem(key));
  assert.deepEqual({ url, step }, { url: knowledge, step: 2 });
  const tab = view.sessionStorage.getItem(key + ':tab');
  view.localStorage.setItem(key + ':active:' + tab, JSON.stringify({
    url: new URL('kien-thuc/rna.html', site).href, step: 3, time: Date.now(),
  }));
  view.dispatchEvent(new view.PageTransitionEvent('pageshow', { persisted: true }));
  assert.equal(view.document.documentElement.dataset.pageDirection, 'back');
});

function point(view, link, name = 'pointerover', pointerType = 'mouse') {
  const event = new view.MouseEvent(name, { bubbles: true });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  link.dispatchEvent(event);
}

test('prefetches just internal article HTML after a sustained hover and strips the fragment', async (t) => {
  const page = new JSDOM(`
    <a id="article" href="../bai-viet/phien-ma-nguoc.html#co-che">Bài học</a>
    <a id="same" href="#muc-luc">Mục lục</a>
    <a id="external" href="https://example.org/bai-viet/phien-ma-nguoc.html">Nguồn ngoài</a>
    <a id="other-project" href="/other/kien-thuc/rna.html">Dự án khác</a>
  `, { url: new URL('kien-thuc/index.html', site) });
  const { window: view } = page;
  const { document } = view;
  t.after(() => view.close());
  initNavigation(document, site);
  assert(document.documentElement.classList.contains('page-enter'));
  const link = document.getElementById('article');

  point(view, link);
  point(view, link, 'pointerout');
  point(view, link, 'pointerover', 'touch');
  for (const id of ['same', 'external', 'other-project']) point(view, document.getElementById(id));
  await delay(110);
  assert.equal(document.querySelector('link[rel="prefetch"]'), null);

  point(view, link);
  assert.equal(document.querySelector('link[rel="prefetch"]'), null);
  await delay(110);
  assert.equal(document.querySelector('link[rel="prefetch"]').href, new URL('bai-viet/phien-ma-nguoc.html', site).href);

  point(view, link);
  await delay(110);
  assert.equal(document.querySelectorAll('link[rel="prefetch"]').length, 1);
});

test('uses navigation prefetch rules when supported and respects data saving', async (t) => {
  const page = new JSDOM('<a href="./kien-thuc/rna.html">RNA</a>', { url: site });
  const { window: view } = page;
  const { document } = view;
  t.after(() => view.close());
  const connection = { saveData: true };
  Object.defineProperty(view.navigator, 'connection', { value: connection });
  view.HTMLScriptElement.supports = type => type === 'speculationrules';
  view.CSSViewTransitionRule = class {};
  initNavigation(document, site);
  assert(!document.documentElement.classList.contains('page-enter'));
  const link = document.querySelector('a');
  const hints = 'script[type="speculationrules"], link[rel="prefetch"]';

  point(view, link);
  await delay(110);
  assert.equal(document.querySelector(hints), null);

  connection.saveData = false;
  point(view, link);
  await delay(110);
  assert.deepEqual(JSON.parse(document.querySelector('script[type="speculationrules"]').textContent), {
    prefetch: [{ urls: [new URL('kien-thuc/rna.html', site).href] }],
  });
  assert.equal(document.querySelectorAll(hints).length, 1);
});
