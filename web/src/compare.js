import { readKnowledgeLinks, readPage, topicPages } from './library/content.js';
import { linkKnowledgeTerms } from './library/knowledge-links.js';
import { initReadingNotes } from './library/reading-notes.js';

function copyArticle(document, source, reading, url) {
  const body = source.querySelector(':scope > article') ?? source;
  const content = document.createDocumentFragment();
  content.append(...Array.from(body.childNodes, node => document.importNode(node, true)));
  content.querySelector('.related-topics')?.remove();
  content.querySelector('h1')?.classList.add('visually-hidden');
  const anchors = new Map([[source.id, reading.id]]);
  for (const element of content.querySelectorAll('[id]')) {
    const id = `${reading.id}-${element.id}`;
    anchors.set(element.id, id);
    element.id = id;
  }

  for (const element of content.querySelectorAll('[aria-labelledby],[aria-describedby],[headers]')) {
    for (const name of ['aria-labelledby', 'aria-describedby', 'headers']) {
      const value = element.getAttribute(name);
      if (value) element.setAttribute(name, value.split(/\s+/u).map(id => anchors.get(id) ?? id).join(' '));
    }
  }
  for (const link of content.querySelectorAll('a[href]')) {
    const href = new URL(link.getAttribute('href'), url);
    const anchor = href.origin === url.origin && href.pathname === url.pathname && anchors.get(href.hash.slice(1));
    link.href = anchor ? `#${anchor}` : href.href;
  }
  for (const image of content.querySelectorAll('img[src]')) image.src = new URL(image.getAttribute('src'), url).href;
  reading.replaceChildren(content);
  linkKnowledgeTerms(reading, url.pathname);
}

export async function initCompare(document) {
  const view = document.defaultView;
  const status = document.querySelector('[data-compare-status]');
  const panes = [...document.querySelectorAll('.compare-pane')].map(element => ({
    tools: element.querySelector('.compare-tools'),
    choice: element.querySelector('select'),
    reading: element.querySelector('.compare-reading'),
    original: element.querySelector('.compare-original'),
    revision: 0,
  }));

  const directory = await readPage({ path: './kien-thuc/index.html' }).catch(() => null);
  if (!directory) {
    status.textContent = 'Chưa tải được danh sách Kiến thức. Bạn vẫn có thể so sánh các bài chủ đề.';
    status.hidden = false;
  }
  const groups = [
    { label: 'Chủ đề chính', pages: topicPages },
    { label: 'Kiến thức', pages: directory ? readKnowledgeLinks(directory.document) : [] },
  ];
  const pages = new Map();
  for (const group of groups) {
    for (const page of group.pages) {
      const key = page.path.split('/').pop().slice(0, -5);
      pages.set(key, { ...page, group: group.label });
    }
  }

  for (const { choice } of panes) {
    choice.replaceChildren();
    for (const { label } of groups) {
      const group = document.createElement('optgroup');
      group.label = label;
      for (const [key, page] of pages) {
        if (page.group !== label) continue;
        const option = document.createElement('option');
        option.value = key;
        option.textContent = page.title;
        group.append(option);
      }
      if (group.children.length) choice.append(group);
    }
    choice.disabled = false;
  }

  const address = new URL(document.URL);
  const params = ['trai', 'phai'];
  const defaults = [...pages.keys()];
  const selected = params.map((param, index) => {
    const key = address.searchParams.get(param);
    return pages.has(key) ? key : defaults[index];
  });
  if (selected[0] === selected[1]) selected[1] = defaults.find(key => key !== selected[0]);

  function syncChoices() {
    for (const [index, { choice }] of panes.entries()) {
      choice.value = selected[index];
      for (const option of choice.options) option.disabled = option.value === selected[1 - index];
      address.searchParams.set(params[index], selected[index]);
    }
    view.history.replaceState(view.history.state, '', address);
  }

  const cached = new Map();
  async function render(index) {
    const pane = panes[index];
    const key = selected[index];
    const page = pages.get(key);
    const url = new URL(page.path, address);
    const revision = ++pane.revision;
    pane.disposeNotes?.();
    pane.disposeNotes = undefined;
    pane.original.href = url.href;
    pane.original.hidden = false;
    pane.reading.setAttribute('aria-busy', 'true');
    const message = document.createElement('p');
    message.setAttribute('role', 'status');
    message.textContent = 'Đang tải bài…';
    pane.reading.replaceChildren(message);
    let pending = cached.get(key);
    if (!pending) {
      pending = readPage(page).then(({ document }) => {
        const source = document.querySelector('main.article-document');
        if (!source) throw new Error('Thiếu nội dung bài đọc.');
        return source;
      });
      cached.set(key, pending);
    }
    try {
      const source = await pending;
      if (revision !== pane.revision) return;
      copyArticle(document, source, pane.reading, url);
      pane.disposeNotes = initReadingNotes(pane.reading, url.pathname, pane.tools);
      pane.reading.scrollTop = 0;
    } catch {
      if (cached.get(key) === pending) cached.delete(key);
      if (revision !== pane.revision) return;
      message.textContent = 'Chưa tải được bài này.';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'header-button';
      retry.textContent = 'Thử lại';
      retry.addEventListener('click', () => {
        pane.reading.focus({ preventScroll: true });
        void render(index);
      });
      pane.reading.append(retry);
    } finally {
      if (revision === pane.revision) pane.reading.removeAttribute('aria-busy');
    }
  }

  for (const [index, { choice }] of panes.entries()) {
    choice.addEventListener('change', () => {
      const key = choice.value;
      if (pages.has(key) && key !== selected[1 - index] && key !== selected[index]) {
        selected[index] = key;
        void render(index);
      }
      syncChoices();
    });
  }
  syncChoices();
  await Promise.all(panes.map((_, index) => render(index)));
}

if (globalThis.document?.querySelector('.compare-grid')) void initCompare(document);
