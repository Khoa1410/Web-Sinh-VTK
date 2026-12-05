import { readPage } from './content.js';
import { createPassageLookup, createRelatedSearch, createSiteSearch, normalizeSearchText } from './search.js';
import { initSearchTarget, readSearchBlocks, searchFragment } from './search-target.js';
import { isExperimentalRequest, readStudyPassages, reasoningPassages, selectGroundedAnswers } from '../support/knowledge.js';
import { maxModelPassages } from '../support/model.js';

const resultsPerPage = 6;
const relatedLimit = 4;
const groupLabels = {
  title: 'Trang khớp tên bài',
  topic: 'Chủ đề chính',
  knowledge: 'Kiến thức liên quan',
  other: 'Vị trí khác',
};

function createResultLink({ path, title, label, text, block, start, end }) {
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
  return link;
}

function createResultPage([first, ...more], showGroup) {
  const item = document.createElement('li');
  if (showGroup) {
    const label = document.createElement('p');
    label.className = 'search-result-group';
    label.textContent = groupLabels[first.group];
    item.append(label);
  }
  item.append(createResultLink(first));
  if (!more.length) return item;

  const details = document.createElement('details');
  details.className = 'search-result-details';
  const summary = document.createElement('summary');
  summary.textContent = `Xem ${more.length} vị trí khác trong trang này`;
  const list = document.createElement('ul');
  for (const result of more) {
    const position = document.createElement('li');
    position.append(createResultLink(result));
    list.append(position);
  }
  details.append(summary, list);
  item.append(details);
  return item;
}

export function initSiteSearch(loadStudyPages, aboutPages, modelSession) {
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
  let matchingPages = [];
  let resultCount = 0;
  let page = 0;
  let complete = true;
  let index;
  let loading;
  let request = 0;
  let relatedTimer;
  let relatedController;

  async function loadSearch() {
    const [study, about] = await Promise.all([loadStudyPages(), Promise.allSettled(aboutPages.map(readPage))]);
    const pages = [...study.pages, ...about.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])];
    if (study.directory) pages.push(study.directory);
    const loaded = pages.map(({ path, title, document }) => ({ path, title, blocks: readSearchBlocks(document) }))
      .filter(page => page.blocks.length);
    const searchable = [home, ...loaded];
    const passageLocation = createPassageLookup(loaded);
    let related;
    return {
      search: createSiteSearch(searchable),
      related: query => (related ??= createRelatedSearch(searchable))(query, maxModelPassages),
      studyAnswers(question) {
        return selectGroundedAnswers(question, readStudyPassages(study)).map(passageLocation).filter(Boolean);
      },
      studyCandidates(question) {
        return reasoningPassages(question, readStudyPassages(study), maxModelPassages).flatMap(passage => {
          const result = passageLocation(passage);
          return result ? [{ ...passage, result }] : [];
        });
      },
      complete: study.complete && about.every(result => result.status === 'fulfilled') && loaded.length === pages.length,
    };
  }

  function renderResults() {
    const first = page * resultsPerPage;
    const end = Math.min(first + resultsPerPage, matchingPages.length);
    const pageCount = Math.ceil(matchingPages.length / resultsPerPage);
    const summary = matchingPages.length
      ? `${first + 1}–${end} / ${matchingPages.length} trang · ${resultCount} vị trí`
      : 'Không tìm thấy từ hoặc cụm từ phù hợp.';
    status.textContent = complete ? summary : `${summary} Một số trang chưa tải được. Bạn có thể tìm lại.`;
    list.replaceChildren(...matchingPages.slice(first, end).map((hits, i, visible) =>
      createResultPage(hits, i === 0 || hits[0].group !== visible[i - 1][0].group)));
    pager.hidden = pageCount <= 1;
    previous.disabled = page === 0;
    next.disabled = page + 1 >= pageCount;
    pageLabel.textContent = `Trang ${page + 1}/${pageCount}`;
  }

  function showResults(results, requestedPage) {
    const byPage = new Map();
    for (const result of results) {
      if (!byPage.has(result.path)) byPage.set(result.path, []);
      byPage.get(result.path).push(result);
    }
    matchingPages = [...byPage.values()];
    resultCount = results.length;
    page = Math.max(0, Math.min(requestedPage, Math.ceil(matchingPages.length / resultsPerPage) - 1));
    renderResults();
  }

  function cancelRelatedSearch() {
    clearTimeout(relatedTimer);
    relatedController?.abort();
  }

  async function updateResults(requestedPage = 0) {
    const currentRequest = ++request;
    cancelRelatedSearch();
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
    const results = data.search(query);
    if (results.length || isExperimentalRequest(normalizeSearchText(query))) {
      showResults(results, requestedPage);
      return;
    }

    const answers = data.studyAnswers(query);
    if (answers.length) {
      showResults(answers, requestedPage);
      return;
    }

    const candidates = data.related(query);
    const grounded = candidates.filter(candidate => candidate.grounded).slice(0, relatedLimit);
    showResults(grounded.map(candidate => candidate.result), requestedPage);
    if (!candidates.length || !modelSession) return;

    relatedController = new AbortController();
    const { signal } = relatedController;
    relatedTimer = setTimeout(async () => {
      if (!await modelSession.start() || signal.aborted) return;
      const unique = new Map();
      for (const candidate of [...data.studyCandidates(query), ...candidates]) {
        const key = `${candidate.result.path}#${candidate.result.block}`;
        if (!unique.has(key)) unique.set(key, candidate);
        if (unique.size === maxModelPassages) break;
      }
      const selected = await modelSession.select(query, [...unique.values()], { purpose: 'search', signal });
      if (!signal.aborted && selected.length) showResults(selected.map(candidate => candidate.result), requestedPage);
    }, 300);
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
  input.addEventListener('compositionstart', cancelRelatedSearch);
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
