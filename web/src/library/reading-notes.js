const omitted = 'h1,nav,script,style,form,button,[hidden],[aria-hidden="true"],.visually-hidden,.related-topics';
const storagePrefix = 'sinh-vtk-reading-notes:';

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

export function initReadingNotes(root, pathname, actions) {
  const document = root.ownerDocument;
  const view = document.defaultView;
  const controller = new view.AbortController();
  const { signal } = controller;
  const key = storagePrefix + pathname;
  const newId = () => view.crypto.randomUUID?.() ?? Array.from(view.crypto.getRandomValues(new Uint32Array(4))).join('-');
  let notes = [];
  let temporary = false;
  let selection;
  let editing;
  let marks;
  let restoreFocus;

  function load() {
    if (temporary) return;
    try {
      const saved = JSON.parse(view.localStorage.getItem(key) ?? '[]');
      notes = Array.isArray(saved) ? saved.filter(note => note && typeof note.id === 'string'
        && typeof note.quote === 'string' && typeof note.text === 'string') : [];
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

  function showList() {
    editing = undefined;
    editor.hidden = true;
    list.hidden = false;
    list.replaceChildren();
    status.textContent = temporary ? 'Ghi chú chỉ còn trong phiên này vì trình duyệt chưa lưu được.'
      : notes.length ? '' : 'Chưa có ghi chú. Bôi chọn một đoạn trong bài để bắt đầu.';
    for (const note of notes) {
      const item = document.createElement('li');
      const quote = document.createElement('blockquote');
      quote.textContent = displayQuote(note.quote);
      item.append(quote);
      if (note.text) {
        const body = document.createElement('p');
        body.textContent = note.text;
        item.append(body);
      }
      if (!marks.has(note.id)) {
        const unavailable = document.createElement('p');
        unavailable.textContent = 'Vị trí đoạn trích đã thay đổi.';
        unavailable.className = 'reading-notes-status';
        item.append(unavailable);
      }
      const buttons = document.createElement('div');
      buttons.className = 'reading-notes-actions';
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
      item.append(buttons);
      list.append(item);
    }
  }

  function save(update) {
    load();
    notes = update(notes);
    if (!temporary) {
      try {
        view.localStorage.setItem(key, JSON.stringify(notes));
      } catch {
        temporary = true;
      }
    }
    marks = paintNotes(root, notes);
  }

  function showDialog() {
    if (!dialog.open) {
      restoreFocus = toolbar.contains(document.activeElement) ? trigger : document.activeElement;
      dialog.showModal();
    }
  }

  function edit(note) {
    selection = undefined;
    toolbar.hidden = true;
    view.getSelection()?.removeAllRanges();
    editing = note;
    editor.querySelector('blockquote').textContent = displayQuote(note.quote);
    input.value = note.text ?? '';
    editor.hidden = false;
    list.hidden = true;
    status.textContent = '';
    showDialog();
    input.focus();
  }

  document.addEventListener('selectionchange', () => {
    const current = view.getSelection();
    const range = current?.rangeCount === 1 && current.getRangeAt(0);
    selection = range && !dialog.open ? anchorSelection(root, range) : null;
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
      ? current : [...current, { ...anchor, id: newId(), text: '' }]);
    if (temporary) {
      showList();
      showDialog();
    }
  });

  trigger.addEventListener('click', () => {
    if (selection) edit(selection);
    else { showList(); showDialog(); }
  });
  root.addEventListener('click', event => {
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
  editor.addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || !editing) return;
    const currentText = articleText(root).text;
    const position = locateNote(currentText, editing);
    save(current => {
      const existing = editing.id ?? current.find(item => position >= 0 && item.quote === editing.quote
        && locateNote(currentText, item) === position)?.id;
      return existing && current.some(item => item.id === existing)
        ? current.map(item => item.id === existing ? { ...item, text } : item)
        : [...current, { ...editing, text, id: existing ?? newId() }];
    });
    showList();
    list.querySelector('button')?.focus();
  });
  editor.querySelector('[data-cancel-note]').addEventListener('click', () => {
    showList();
    dialog.querySelector('header button').focus();
  });
  dialog.addEventListener('close', () => {
    restoreFocus?.focus({ preventScroll: true });
    restoreFocus = undefined;
  });

  function refresh() {
    load();
    marks = paintNotes(root, notes);
    if (dialog.open && editor.hidden) showList();
  }

  view.addEventListener('storage', event => { if (event.key === key || event.key === null) refresh(); }, { signal });
  view.addEventListener('pageshow', event => { if (event.persisted) refresh(); }, { signal });
  refresh();

  return () => {
    controller.abort();
    trigger.remove();
    toolbar.remove();
    dialog.remove();
  };
}
