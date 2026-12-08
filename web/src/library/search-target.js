import { initArticleToc } from './article-toc.js';
import { linkKnowledgeTerms } from './knowledge-links.js';
import { initReadingNotes } from './reading-notes.js';

const textBlock = 'h1,h2,h3,h4,h5,h6,p,li,th,td,figcaption,dt,dd,blockquote';
const excluded = '[hidden],[aria-hidden="true"],.visually-hidden,form,script,style,noscript,.article-toc,#search-results,#support-chat';
const targetClass = 'search-hit-target';

export function readSearchBlocks(doc) {
  const { SHOW_TEXT } = doc.defaultView?.NodeFilter ?? globalThis.NodeFilter;
  const blocks = [];
  for (const root of doc.querySelectorAll('main,footer')) {
    const walker = doc.createTreeWalker(root, SHOW_TEXT);
    let block;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (parent.closest(excluded)) continue;
      const owner = parent.closest(textBlock) ?? parent;
      if (owner !== block?.owner) {
        if (!node.data.trim()) continue;
        block = { owner, text: '', nodes: [] };
        blocks.push(block);
      }
      block.nodes.push(node);
      block.text += node.data;
    }
  }

  const subheadings = new Map();
  for (const block of blocks) {
    const { owner } = block;
    const section = owner.closest('section, nav');
    const group = owner.closest('section, nav, article');
    const heading = doc.getElementById(section?.getAttribute('aria-labelledby'));
    if (owner.matches('h3,h4,h5,h6')) subheadings.set(group, block.text.trim());
    block.label = [heading?.textContent.trim(), subheadings.get(group)].filter(Boolean).join(' › ');
  }
  return blocks;
}

export function searchFragment(block, start, end) {
  return `#tim-chu-${block}-${start}-${end}`;
}

function markText({ nodes }, start, end) {
  const marks = [];
  let offset = 0;
  for (const node of nodes) {
    const length = node.length;
    const from = Math.max(0, start - offset);
    const to = Math.min(length, end - offset);
    offset += length;
    if (from >= to) continue;

    if (to < length) node.splitText(to);
    const selected = from ? node.splitText(from) : node;
    const mark = document.createElement('mark');
    mark.className = targetClass;
    selected.replaceWith(mark);
    mark.append(selected);
    marks.push(mark);
  }
  return marks;
}

export function initSearchTarget() {
  let marks = [];

  function showTarget() {
    for (const mark of marks) {
      const parent = mark.parentNode;
      mark.replaceWith(...mark.childNodes);
      parent.normalize();
    }
    marks = [];

    const match = /^#tim-chu-(\d+)-(\d+)-(\d+)$/.exec(location.hash);
    if (!match) return;
    const [index, start, end] = match.slice(1).map(Number);
    const block = readSearchBlocks(document)[index];
    if (!block || start >= end || end > block.text.length) return;

    marks = markText(block, start, end);
    const target = marks[0];
    target.id = location.hash.slice(1);
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'center' });
  }

  window.addEventListener('hashchange', showTarget);
  showTarget();
}

if (globalThis.document) {
  const article = document.querySelector('.article-document');
  const site = new URL('../../', import.meta.url);
  const pathname = new URL(document.URL).pathname;
  const path = pathname.slice(site.pathname.length);
  const lesson = article && /^(?:bai-viet|kien-thuc)\/(?!index\.html$)([\w-]+)\.html$/u.exec(path);
  if (article) {
    linkKnowledgeTerms(article);
    initArticleToc(article);
    initSearchTarget();
  }

  let compare = document.querySelector('body > .compare-shortcut');
  if (lesson) {
    compare = document.createElement('a');
    const destination = new URL('so-sanh.html', site);
    destination.searchParams.set('trai', lesson[1]);
    compare.className = 'compare-shortcut';
    compare.href = destination.href;
    compare.setAttribute('aria-label', 'So sánh bài đang đọc');
    compare.textContent = 'So sánh';
  }
  const actions = document.createElement('div');
  actions.className = 'reading-shortcuts';
  document.body.append(actions);
  initReadingNotes(lesson ? article : null, lesson ? pathname : null, actions, site);
  if (compare) actions.append(compare);
}
