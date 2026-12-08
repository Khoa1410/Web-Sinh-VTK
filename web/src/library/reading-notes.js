import { readKnowledgeLinks, readPage, topicPages } from './content.js';

const omitted = 'h1,nav,script,style,form,button,[hidden],[aria-hidden="true"],.visually-hidden,.related-topics';
const storagePrefix = 'sinh-vtk-reading-notes:';
const titleLookups = new Map();

function savedNotes(storage, key) {
  const saved = JSON.parse(storage.getItem(key) ?? '[]');
  return Array.isArray(saved) ? saved.filter(note => note && typeof note.id === 'string'
    && typeof note.quote === 'string' && typeof note.text === 'string') : [];
}

function otherPages(view, site, currentPath) {
  const groups = [];
  try {
    const storage = view.localStorage;
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (!key?.startsWith(storagePrefix)) continue;
      const path = key.slice(storagePrefix.length);
      if (path === currentPath || !path.startsWith(site.pathname)
        || !/^(bai-viet|kien-thuc)\/(?!index\.html$)[\w-]+\.html$/u.test(path.slice(site.pathname.length))) continue;
      try {
        const notes = savedNotes(storage, key);
        if (notes.length) groups.push({ path, notes });
      } catch {
        // A malformed entry does not prevent other saved notes from opening.
      }
    }
  } catch {
    return [];
  }
  return groups.sort((a, b) => a.path.localeCompare(b.path));
}

function catalogueTitles(site) {
  if (!titleLookups.has(site.href)) {
    titleLookups.set(site.href, readPage({ path: new URL('kien-thuc/index.html', site).href })
      .then(({ document }) => new Map(readKnowledgeLinks(document).map(page => [new URL(page.path, site).pathname, page.title])))
      .catch(() => {
        titleLookups.delete(site.href);
        return new Map();
      }));
  }
  return titleLookups.get(site.href);
}

function articleText(root) {
  const document = root.ownerDocument;
  const content = root.querySelector(':scope > article') ?? root;
  const { SHOW_TEXT, FILTER_ACCEPT, FILTER_REJECT } = document.defaultView.NodeFilter;
  const walker = document.createTreeWalker(content, SHOW_TEXT, {
    acceptNode: node => node.length && !node.parentElement.closest(omitted) ? FILTER_ACCEPT : FILTER_REJECT,
  });
  const nodes = [];
  let text = '';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push({ node, start: text.length });
    text += node.data;
  }
  return { text, nodes };
}

export function locateNote(text, { start, quote, before, after }) {
  if (!quote) return -1;
  const matches = [];
  for (let index = text.indexOf(quote); index !== -1; index = text.indexOf(quote, index + 1)) {
    const left = Boolean(before) && text.slice(Math.max(0, index - before.length), index) === before;
    const rightStart = index + quote.length;
    const right = Boolean(after) && text.slice(rightStart, rightStart + after.length) === after;
    if (index === start && (!before || left) && (!after || right)) return index;
    matches.push({ index, score: Number(left) + Number(right) });
  }
  if (matches.length === 1) return matches[0].index;
  const [first, second] = matches.sort((a, b) => b.score - a.score);
  return first && first.score > second.score ? first.index : -1;
}

function anchorSelection(root, range) {
  if (range.collapsed || !root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const { text, nodes } = articleText(root);
  let start;
  let end;
  for (const entry of nodes) {
    if (!range.intersectsNode(entry.node)) continue;
    const from = entry.node === range.startContainer ? range.startOffset : 0;
    const to = entry.node === range.endContainer ? range.endOffset : entry.node.length;
    if (to <= from) continue;
    start ??= entry.start + from;
    end = entry.start + to;
  }
  if (start === undefined) return null;
  const raw = text.slice(start, end);
  const quote = raw.trim();
  if (!quote) return null;
  start += raw.length - raw.trimStart().length;
  end = start + quote.length;
  return { start, quote, before: text.slice(Math.max(0, start - 36), start), after: text.slice(end, end + 36) };
}

function paintNotes(root, notes) {
  const previous = root.querySelectorAll('mark[data-reading-note]');
  for (const mark of previous) mark.replaceWith(...mark.childNodes);
  if (previous.length) root.normalize();
  const marks = new Map();
  for (const note of notes) {
    const { text, nodes } = articleText(root);
    const start = locateNote(text, note);
    if (start === -1) continue;
    const end = start + note.quote.length;
    for (const entry of nodes) {
      const from = Math.max(0, start - entry.start);
      const to = Math.min(entry.node.length, end - entry.start);
      if (to <= from) continue;
      if (to < entry.node.length) entry.node.splitText(to);
      const selected = from ? entry.node.splitText(from) : entry.node;
      const mark = root.ownerDocument.createElement('mark');
      mark.dataset.readingNote = note.id;
      if (note.text) mark.classList.add('has-note');
      selected.replaceWith(mark);
      mark.append(selected);
      if (!marks.has(note.id)) marks.set(note.id, mark);
    }
  }
  return marks;
}

const displayQuote = quote => quote.replace(/\s+/gu, ' ');

export function initReadingNotes(root, pathname, actions, site = new URL('../../', import.meta.url)) {
  const document = actions.ownerDocument;
  const view = document.defaultView;
  const controller = new view.AbortController();
  const { signal } = controller;
  const key = storagePrefix + pathname;
  const articleTitle = root?.querySelector('h1')?.textContent.trim();
  const newId = () => view.crypto.randomUUID?.() ?? Array.from(view.crypto.getRandomValues(new Uint32Array(4))).join('-');
  let notes = [];
  let temporary = false;
  let selection;
  let editing;
  let marks;
  let restoreFocus;

  function load() {
    if (!root || temporary) return;
    try {
      notes = savedNotes(view.localStorage, key);
    } catch {
      temporary = true;
    }
  }

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'header-button reading-notes-trigger';
  trigger.title = 'Ghi chú và đoạn tô sáng';
  trigger.setAttribute('aria-label', 'Ghi chú và đoạn tô sáng');
  trigger.innerHTML = '<span class="reading-notes-icon" aria-hidden="true"></span>';
  actions.append(trigger);

  const toolbar = document.createElement('div');
  toolbar.className = 'reading-selection-tools';
  toolbar.hidden = true;
  toolbar.innerHTML = '<button type="button" data-highlight>Tô sáng</button><button type="button" data-write-note>Ghi chú</button>';

  const dialog = document.createElement('dialog');
  dialog.className = 'reading-notes-dialog';
  dialog.setAttribute('aria-label', 'Ghi chú và đoạn tô sáng');
  dialog.innerHTML = `
    <header class="reading-notes-heading">
      <h2>Ghi chú</h2>
      <form method="dialog"><button class="header-button" type="submit">Đóng</button></form>
    </header>
    <form class="reading-note-editor" hidden>
      <blockquote></blockquote>
      <label>Ghi chú của bạn <textarea required rows="4" maxlength="4000"></textarea></label>
      <div class="reading-notes-actions">
        <button class="header-button reading-note-primary" type="submit">Lưu ghi chú</button>
        <button class="header-button" type="button" data-cancel-note>Hủy</button>
      </div>
    </form>
    <ul class="reading-notes-list"></ul>
    <p class="reading-notes-status" role="status"></p>`;
  document.body.append(toolbar, dialog);

  const editor = dialog.querySelector('.reading-note-editor');
  const input = editor.querySelector('textarea');
  const list = dialog.querySelector('ul');
  const status = dialog.querySelector('[role="status"]');

  function noteGroup(group) {
    const current = group.path === pathname;
    const item = document.createElement('li');
    const heading = document.createElement('h3');
    const topics = topicPages.find(page => new URL(page.path, site).pathname === group.path);
    const title = (current && articleTitle) || topics?.title || group.notes.find(note => note.title)?.title;
    heading.textContent = title || group.path.split('/').at(-1).slice(0, -5).replaceAll('-', ' ');
    if (!title && group.path.includes('/kien-thuc/')) {
      void catalogueTitles(site).then(titles => {
        if (titles.has(group.path)) heading.textContent = titles.get(group.path);
      });
    }
    const entries = document.createElement('ul');
    item.append(heading, entries);

    for (const note of group.notes) {
      const item = document.createElement('li');
      const quote = document.createElement('blockquote');
      quote.textContent = displayQuote(note.quote);
      item.append(quote);
      if (note.text) {
        const body = document.createElement('p');
        body.textContent = note.text;
        item.append(body);
      }
      if (current && !marks.has(note.id)) {
        const unavailable = document.createElement('p');
        unavailable.textContent = 'Vị trí đoạn trích đã thay đổi.';
        unavailable.className = 'reading-notes-status';
        item.append(unavailable);
      }
      const buttons = document.createElement('div');
      buttons.className = 'reading-notes-actions';
      if (current) {
        for (const [action, label] of [['jump', 'Đến đoạn'], ['edit', note.text ? 'Sửa' : 'Thêm ghi chú'], ['remove', 'Xóa']]) {
          if (action === 'jump' && !marks.has(note.id)) continue;
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'header-button';
          button.dataset.action = action;
          button.dataset.note = note.id;
          button.textContent = label;
          buttons.append(button);
        }
      } else {
        const link = document.createElement('a');
        const target = new URL(group.path, site);
        target.hash = `ghi-chu-${encodeURIComponent(note.id)}`;
        link.className = 'header-button';
        link.href = target.href;
        link.textContent = 'Đến đoạn';
        buttons.append(link);
      }
      item.append(buttons);
      entries.append(item);
    }
    return item;
  }

  function showList() {
    editing = undefined;
    editor.hidden = true;
    list.hidden = false;
    const groups = otherPages(view, site, pathname);
    if (root && notes.length) groups.unshift({ path: pathname, notes });
    list.replaceChildren(...groups.map(noteGroup));
    status.textContent = temporary ? 'Ghi chú chỉ còn trong phiên này vì trình duyệt chưa lưu được.'
      : groups.length ? '' : 'Chưa có ghi chú. Bôi chọn một đoạn trong bài để bắt đầu.';
  }

  function save(update, { repaint = true } = {}) {
    load();
    notes = update(notes);
    if (!temporary) {
      try {
        view.localStorage.setItem(key, JSON.stringify(notes));
      } catch {
        temporary = true;
      }
    }
    if (repaint) marks = paintNotes(root, notes);
  }

  function persistEdit(value = input.value) {
    if (!editing) return;
    const { note, original, persisted } = editing;
    const text = value.trim() ? value : original ? '' : undefined;
    if (text === persisted) return;

    save(current => {
      if (text === undefined) return current.filter(item => item.id !== note.id);
      if (current.some(item => item.id === note.id)) {
        return current.map(item => item.id === note.id ? { ...item, text } : item);
      }
      return [...current, { ...note, text }];
    }, { repaint: false });
    editing.persisted = text;
    status.textContent = temporary ? 'Trình duyệt chưa lưu được ghi chú trên thiết bị.' : 'Đã tự lưu.';
  }

  function showDialog() {
    if (!dialog.open) {
      restoreFocus = toolbar.contains(document.activeElement) ? trigger : document.activeElement;
      dialog.showModal();
    }
  }

  function edit(anchor) {
    selection = undefined;
    toolbar.hidden = true;
    view.getSelection()?.removeAllRanges();
    load();
    const text = articleText(root).text;
    const position = locateNote(text, anchor);
    const original = anchor.id ? notes.find(item => item.id === anchor.id)
      : notes.find(item => position >= 0 && item.quote === anchor.quote && locateNote(text, item) === position);
    const note = original ?? { ...anchor, id: anchor.id ?? newId(), title: articleTitle };
    editing = { note, original, persisted: original?.text };
    editor.querySelector('blockquote').textContent = displayQuote(note.quote);
    input.value = note.text ?? '';
    editor.hidden = false;
    list.hidden = true;
    status.textContent = temporary ? 'Trình duyệt chưa lưu được ghi chú trên thiết bị.'
      : 'Thay đổi được tự lưu trên trình duyệt này.';
    showDialog();
    input.focus();
  }

  document.addEventListener('selectionchange', () => {
    const current = view.getSelection();
    const range = current?.rangeCount === 1 && current.getRangeAt(0);
    selection = root && range && !dialog.open ? anchorSelection(root, range) : null;
    toolbar.hidden = !selection;
    if (!selection) return;
    const bounds = range.getBoundingClientRect();
    const left = Math.max(8, Math.min(bounds.left, view.innerWidth - toolbar.offsetWidth - 8));
    const above = bounds.top - toolbar.offsetHeight - 8;
    const top = above >= 8 ? above : Math.min(bounds.bottom + 8, view.innerHeight - toolbar.offsetHeight - 8);
    toolbar.style.setProperty('--selection-left', `${left}px`);
    toolbar.style.setProperty('--selection-top', `${Math.max(8, top)}px`);
  }, { signal });
  view.addEventListener('scroll', () => { toolbar.hidden = true; }, { capture: true, passive: true, signal });
  toolbar.addEventListener('pointerdown', event => event.preventDefault());
  toolbar.addEventListener('click', event => {
    if (!selection) return;
    const anchor = selection;
    selection = undefined;
    toolbar.hidden = true;
    view.getSelection()?.removeAllRanges();
    if (event.target.closest('[data-write-note]')) {
      edit(anchor);
      return;
    }
    const text = articleText(root).text;
    save(current => current.some(item => item.quote === anchor.quote && locateNote(text, item) === anchor.start)
      ? current : [...current, { ...anchor, id: newId(), text: '', title: articleTitle }]);
    if (temporary) {
      showList();
      showDialog();
    }
  });

  trigger.addEventListener('click', () => {
    if (selection) edit(selection);
    else { showList(); showDialog(); }
  });
  root?.addEventListener('click', event => {
    if (event.target.closest('a') || !view.getSelection()?.isCollapsed) return;
    const mark = event.target.closest('[data-reading-note]');
    const note = mark && notes.find(item => item.id === mark.dataset.readingNote);
    if (note) edit(note);
  }, { signal });
  list.addEventListener('click', event => {
    const action = event.target.closest('button')?.dataset;
    const note = action && notes.find(item => item.id === action.note);
    if (!note) return;
    if (action.action === 'edit') edit(note);
    else if (action.action === 'jump') {
      const mark = marks.get(note.id);
      if (mark) {
        dialog.close();
        restoreFocus = mark;
        mark.tabIndex = -1;
        mark.focus({ preventScroll: true });
        mark.scrollIntoView({ block: 'center' });
      }
    } else {
      save(current => current.filter(item => item.id !== note.id));
      showList();
      (list.querySelector('button') ?? dialog.querySelector('header button')).focus();
    }
  });
  editor.addEventListener('input', () => persistEdit());
  editor.addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || !editing) return;
    persistEdit(text);
    marks = paintNotes(root, notes);
    showList();
    list.querySelector('button')?.focus();
  });
  editor.querySelector('[data-cancel-note]').addEventListener('click', () => {
    if (editing && editing.persisted !== editing.original?.text) {
      const { note, original, persisted } = editing;
      save(current => {
        const saved = current.find(item => item.id === note.id);
        if (saved?.text !== persisted) return current;
        if (!original) return current.filter(item => item.id !== note.id);
        return current.map(item => item.id === note.id ? original : item);
      });
    }
    showList();
    dialog.querySelector('header button').focus();
  });
  dialog.addEventListener('close', () => {
    if (editing) {
      persistEdit();
      marks = paintNotes(root, notes);
      showList();
    }
    if (restoreFocus) (restoreFocus.isConnected ? restoreFocus : trigger).focus({ preventScroll: true });
    restoreFocus = undefined;
  });

  function refresh() {
    load();
    if (root) marks = paintNotes(root, notes);
    if (dialog.open && editor.hidden) showList();
  }

  function followNoteLink() {
    if (!root || view.location.pathname !== pathname) return;
    const prefix = '#ghi-chu-';
    if (!view.location.hash.startsWith(prefix)) return;
    const note = notes.find(item => encodeURIComponent(item.id) === view.location.hash.slice(prefix.length));
    const mark = note && marks.get(note.id);
    if (!mark) return;
    mark.tabIndex = -1;
    mark.focus({ preventScroll: true });
    mark.scrollIntoView({ block: 'center' });
  }

  view.addEventListener('storage', event => {
    if (event.key === key || event.key === null) refresh();
    else if (event.key?.startsWith(storagePrefix) && dialog.open && editor.hidden) showList();
  }, { signal });
  view.addEventListener('pageshow', event => { if (event.persisted) refresh(); }, { signal });
  view.addEventListener('pagehide', () => persistEdit(), { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) persistEdit(); }, { signal });
  refresh();
  if (root && view.location.pathname === pathname) {
    view.addEventListener('hashchange', followNoteLink, { signal });
    if (view.location.hash.startsWith('#ghi-chu-')) view.requestAnimationFrame(followNoteLink);
  }

  return () => {
    persistEdit();
    controller.abort();
    trigger.remove();
    toolbar.remove();
    dialog.remove();
  };
}
