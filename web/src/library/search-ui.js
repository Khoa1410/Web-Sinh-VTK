import { readPage } from './content.js';
import { createSiteSearch } from './search.js';
import { initSearchTarget, readSearchBlocks, searchFragment } from './search-target.js';

const resultsPerPage = 6;

function createResult({ path, title, label, text, block, start, end }) {
  const item = document.createElement('li');
  const link = document.createElement('a');
  const location = document.createElement('span');
  const snippet = document.createElement('span');
  const match = document.createElement('mark');
  const before = Math.max(0, start - 48);
  const after = Math.min(text.length, end + 72);
  const clean = value => value.replace(/\s+/g, ' ');

  link.href = path + searchFragment(block, start, end);
  location.className = 'search-result-location';
  location.textContent = [title, label].filter(Boolean).join(' › ');
  snippet.className = 'search-result-snippet';
  match.textContent = clean(text.slice(start, end));
  snippet.append(
    (before ? '…' : '') + clean(text.slice(before, start)),
    match,
    clean(text.slice(end, after)).trimEnd() + (after < text.length ? '…' : ''),
  );
  link.append(location, snippet);
  item.append(link);
  return item;
}

export function initSiteSearch(loadStudyPages, aboutPages) {
  const input = document.getElementById('search-query');
  const panel = document.getElementById('search-results');
  const heading = document.getElementById('search-results-title');
  const status = document.getElementById('result-count');
  const list = document.getElementById('search-result-list');
  const pager = document.getElementById('search-pager');
  const previous = document.getElementById('search-previous');
  const next = document.getElementById('search-next');
  const pageLabel = document.getElementById('search-page');
  const home = { path: '', title: 'Trang chủ', blocks: readSearchBlocks(document) };
  let results = [];
  let page = 0;
  let complete = true;
  let index;
  let loading;
  let request = 0;

  async function loadSearch() {
    const [study, about] = await Promise.all([loadStudyPages(), Promise.allSettled(aboutPages.map(readPage))]);
    const pages = [...study.pages, ...about.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])];
    if (study.directory) pages.push(study.directory);
    const loaded = pages.map(({ path, title, document }) => ({ path, title, blocks: readSearchBlocks(document) }))
      .filter(page => page.blocks.length);
    return { search: createSiteSearch([home, ...loaded]), complete: study.complete
      && about.every(result => result.status === 'fulfilled') && loaded.length === pages.length };
  }

  function renderResults() {
    const first = page * resultsPerPage;
    const end = Math.min(first + resultsPerPage, results.length);
    const pageCount = Math.ceil(results.length / resultsPerPage);
    const summary = results.length ? `${first + 1}–${end} / ${results.length} vị trí` : 'Không tìm thấy từ hoặc cụm từ phù hợp.';
    status.textContent = complete ? summary : `${summary} Một số trang chưa tải được. Bạn có thể tìm lại.`;
    list.replaceChildren(...results.slice(first, end).map(createResult));
    pager.hidden = pageCount <= 1;
    previous.disabled = page === 0;
    next.disabled = page + 1 >= pageCount;
    pageLabel.textContent = `Trang ${page + 1}/${pageCount}`;
  }

  async function updateResults(requestedPage = 0) {
    const currentRequest = ++request;
    const query = input.value.trim();
    panel.hidden = !query;
    if (!query) return;

    if (!index) {
      status.textContent = 'Đang tải nội dung để tìm kiếm…';
      list.replaceChildren();
      pager.hidden = true;
    }
    const data = index ?? await (loading ??= loadSearch().finally(() => { loading = undefined; }));
    if (data.complete) index = data;
    if (currentRequest !== request) return;

    complete = data.complete;
    results = data.search(query);
    page = Math.max(0, Math.min(requestedPage, Math.ceil(results.length / resultsPerPage) - 1));
    renderResults();
  }

  function saveSearch() {
    history.replaceState({ ...history.state, searchQuery: input.value, searchPage: input.value.trim() ? page : 0 }, '');
  }

  input.value = history.state?.searchQuery ?? '';
  updateResults(history.state?.searchPage ?? 0);
  initSearchTarget();

  input.addEventListener('input', event => {
    if (!event.isComposing) updateResults();
  });
  input.addEventListener('compositionend', () => updateResults());
  document.getElementById('library-search').addEventListener('submit', event => {
    event.preventDefault();
    updateResults();
    if (!panel.hidden) heading.focus();
  });
  document.getElementById('clear-search').addEventListener('click', () => {
    input.value = '';
    updateResults();
    saveSearch();
    input.focus();
  });
  previous.addEventListener('click', () => {
    page--;
    renderResults();
    if (previous.disabled) next.focus();
  });
  next.addEventListener('click', () => {
    page++;
    renderResults();
    if (next.disabled) previous.focus();
  });
  document.addEventListener('click', event => {
    if (event.target.closest('#search-result-list a, .topic-link, .topic-menu a, .article-card a')) saveSearch();
  });
}
