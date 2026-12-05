// Các ca kiểm thử tìm kiếm dùng nội dung HTML hiện tại của web.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { articlePath, articles } from '../web/src/library/content.js';
import { linkKnowledgeTerms } from '../web/src/library/knowledge-links.js';
import { createRelatedSearch, createSiteSearch, normalizeSearchText } from '../web/src/library/search.js';
import { readSearchBlocks, searchFragment } from '../web/src/library/search-target.js';
import { initSiteSearch } from '../web/src/library/search-ui.js';
import { createModelSession } from '../web/src/support/model.js';

const source = new URL('../web/', import.meta.url);
const directoryPath = './kien-thuc/index.html';
const directoryHtml = await readFile(new URL(directoryPath, source), 'utf8');
const { document: directory } = new JSDOM(directoryHtml).window;
const lessons = Array.from(directory.querySelectorAll('main a.article-card'), link => ({
  path: './kien-thuc/' + link.getAttribute('href').slice(2), title: link.querySelector('h2').textContent.trim(),
}));
const topicPages = articles.map(({ slug, title }) => ({ title, path: articlePath(slug) }));
const pages = await Promise.all([
  { title: 'Trang chủ', path: './index.html' },
  ...topicPages, ...lessons,
].map(async page => {
  const html = await readFile(new URL(page.path, source), 'utf8');
  const { document } = new JSDOM(html).window;
  return { ...page, document, blocks: readSearchBlocks(document) };
}));
const search = createSiteSearch(pages);
const matchedText = result => result.text.slice(result.start, result.end);

test('links knowledge terms without changing searchable text or nesting links', async () => {
  const path = new URL(articlePath('phien-ma-nguoc'), source);
  const { document } = new JSDOM(await readFile(path, 'utf8'), { url: path.href }).window;
  const main = document.querySelector('main');
  const before = readSearchBlocks(document).map(({ text, label }) => [text, label]);
  const handWritten = [...main.querySelectorAll('a')];

  linkKnowledgeTerms(main);
  const links = [...main.querySelectorAll('.knowledge-term')];
  for (const [term, target] of [
    ['RNA', 'rna.html'], ['mRNA', 'rna.html#cac-loai-rna'], ['DNA', 'dna.html'],
    ['RNA polymerase', 'enzyme.html'], ['protein', 'protein.html'], ['nucleotide', 'nucleotide.html'],
    ['NST', 'nhiem-sac-the.html'], ['nhiễm sắc thể', 'nhiem-sac-the.html'],
    ['đầu mút nhiễm sắc thể', 'nhiem-sac-the.html#dau-mut'], ['enzyme telomerase', 'telomerase.html'],
    ['intron', 'intron-exon.html#intron'], ['retrovirus', 'retrovirus.html'],
  ]) {
    assert.ok(links.some(link => link.textContent.toLowerCase() === term.toLowerCase() && link.href.endsWith('/kien-thuc/' + target)), term);
  }
  assert.deepEqual(readSearchBlocks(document).map(({ text, label }) => [text, label]), before);
  assert.ok(handWritten.every(link => main.contains(link)));
  assert.equal(main.querySelector('a a'), null);
  linkKnowledgeTerms(main);
  assert.equal(main.querySelectorAll('.knowledge-term').length, links.length);
});

test('does not match part of a word or link a lesson back to itself', () => {
  const url = new URL('kien-thuc/protein.html', source);
  const content = '<main><p>protein, proteinase, ADN, mRNA và prôtêin</p></main>';
  const { document } = new JSDOM(content, { url: url.href }).window;
  linkKnowledgeTerms(document.querySelector('main'));
  assert.deepEqual([...document.querySelectorAll('a')].map(link => link.textContent), ['ADN', 'mRNA']);
});

test('indexes the current home, footer, and all topic pages', () => {
  assert.ok(search('sinh học phân tử').some(result => result.path === './index.html'));
  assert.ok(search('về chúng tôi').some(result => result.path === './index.html' && result.label === 'Về chúng tôi'));
  for (const { path, blocks } of pages.filter(page => page.path !== './index.html')) {
    const heading = blocks.find(({ owner }) => owner.matches('h1'));
    assert.ok(heading, `Expected a main heading in ${path}`);
    assert.ok(search(heading.text).some(result => result.path === path));
  }
  assert.deepEqual(search('Câu hỏi của bạn'), []);
});

test('returns a distinct location for each occurrence in the same heading', () => {
  const path = articlePath('phien-ma-nguoc');
  const page = pages.find(page => page.path === path);
  const block = page.blocks.findIndex(({ owner }) => owner.id === 'phan-biet');
  assert.notEqual(block, -1);

  const positions = [...page.blocks[block].text.matchAll(/\bphiên\b/giu)].map(match => match.index);
  assert.ok(positions.length > 1);
  const results = search('phiên').filter(result => result.path === path && result.block === block);
  assert.deepEqual(results.map(({ start }) => start), positions);
  assert.equal(new Set(results.map(({ start, end }) => searchFragment(block, start, end))).size, positions.length);
});

test('finds adjacent phrase words across inline markup and folds Vietnamese accents', () => {
  const query = 'phiên mã ngược tạo ra cDNA';
  const results = search(query);
  const inline = results.find(result => result.path === articlePath('cong-nghe-nhan-dong'));
  assert.ok(inline);
  assert.equal(matchedText(inline), query);
  assert.deepEqual(search('phien, ma nguoc tao ra cdna'), results);
  assert.deepEqual(search(query.normalize('NFD')), results);
  assert.deepEqual(search(''), []);
  assert.deepEqual(search('...'), []);
});

test('preserves offsets when the searchable text itself uses decomposed Unicode', () => {
  const heading = pages[0].blocks.find(({ owner }) => owner.id === 'hero-title').text;
  const text = `🌱  ${heading.normalize('NFD')}`;
  const search = createSiteSearch([{ blocks: [{ text }] }]);
  const [hit] = search(heading);
  assert.equal(hit.start, 4);
  assert.equal(matchedText(hit), heading.normalize('NFD'));
});

test('handles prefixes and typos while keeping known terms distinct', () => {
  for (const typo of ['nguo', 'nguuoc', 'ngoc', 'ngupc', 'nguco']) {
    assert.ok(search(`phien ma ${typo}`).some(result => normalizeSearchText(matchedText(result)) === 'phien ma nguoc'));
  }
  assert.ok(search('cnda').some(result => matchedText(result) === 'cDNA'));
  const dna = search('DNA');
  assert.ok(dna.length && dna.every(result => /^(dna|adn)$/i.test(matchedText(result))));
  assert.deepEqual(search('ADN'), dna);
  assert.deepEqual(search('ARN'), search('RNA'));
});

test('prioritizes the corresponding title for every lesson and topic', () => {
  for (const { path, title } of [...lessons, ...topicPages]) {
    const [first] = search(normalizeSearchText(title));
    assert.equal(first?.path, path, title);
    assert.equal(first.group, 'title', title);
  }
  for (const term of ['intron', 'exon']) {
    const [first] = search(term);
    assert.equal(first?.path, './kien-thuc/intron-exon.html');
    assert.equal(first.group, 'title');
  }
  for (const [term, slug] of [['ARN', 'rna'], ['ADN', 'dna']]) {
    assert.equal(search(term)[0]?.path, `./kien-thuc/${slug}.html`);
  }
});

test('recognizes definition questions and prefers the introduction of the matching lesson', () => {
  for (const { path, title } of [...lessons, ...topicPages]) {
    const [first] = search(`${title} là gì vậy?`);
    assert.equal(first?.path, path, title);
  }
  for (const query of ['retrovirus là gì', 'retrovirus co nghia la gi', 'Thế nào là retrovirus?', 'Định nghĩa về retrovirus']) {
    const [first] = search(query);
    assert.equal(first?.path, './kien-thuc/retrovirus.html');
    assert.match(first.text, /^Retrovirus là một nhóm/u);
  }
  assert.equal(search('ADN la gi')[0]?.path, './kien-thuc/dna.html');
  assert.deepEqual(search('sân bay là gì'), []);
});

async function openSearch(t) {
  const html = await readFile(new URL('./index.html', source), 'utf8');
  const { window } = new JSDOM(html, { url: 'https://example.test/Web-Sinh-VTK/index.html', pretendToBeVisual: true });
  const { document, history, location, NodeFilter } = window;
  for (const [key, value] of Object.entries({ document, window, history, location, NodeFilter, isSecureContext: true, Worker: class {} })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => { if (original) Object.defineProperty(globalThis, key, original); else delete globalThis[key]; });
  }
  t.after(() => window.close());
  const study = { pages: pages.slice(1), directory: { path: directoryPath, title: 'Kiến thức', document: directory }, complete: true };
  return { window, study };
}

test('shows one primary hit per page in priority order and keeps its other locations accessible', async (t) => {
  const { study, window } = await openSearch(t);
  initSiteSearch(async () => study, []);
  const input = document.getElementById('search-query');
  const list = document.getElementById('search-result-list');
  input.value = 'RNA';
  input.dispatchEvent(new window.Event('input'));
  for (let i = 0; !list.children.length && i < 100; i++) await delay(5);

  const items = [...list.children];
  assert.equal(items.length, 6);
  const paths = items.map(item => new URL(item.querySelector('a').href).pathname.replace('/Web-Sinh-VTK/', './'));
  assert.equal(paths[0], './kien-thuc/rna.html');
  const relatedTopics = topicPages.filter(page => search('RNA').some(hit => hit.path === page.path));
  const firstRelatedLesson = 1 + relatedTopics.length;
  assert.deepEqual(paths.slice(1, firstRelatedLesson), relatedTopics.map(page => page.path));
  assert(paths.slice(firstRelatedLesson).every(path => path.startsWith('./kien-thuc/')));
  assert.deepEqual(items.flatMap(item => item.querySelector('.search-result-group')?.textContent ?? []), [
    'Trang khớp tên bài', 'Chủ đề chính', 'Kiến thức liên quan',
  ]);
  assert.equal(new Set(paths).size, paths.length);

  const details = items[0].querySelector('details');
  assert(details);
  assert.equal(details.open, false);
  details.querySelector('summary').click();
  assert.equal(details.open, true);
  const otherLocations = [...details.querySelectorAll('a')];
  assert(otherLocations.length);
  assert(otherLocations.every(link => /rna\.html#tim-chu-\d+-\d+-\d+$/u.test(link.href)));
  assert.equal(otherLocations.length + 1, search('RNA').filter(hit => hit.path === './kien-thuc/rna.html').length);

  const next = document.getElementById('search-next');
  assert(!next.disabled);
  next.click();
  assert.match(document.getElementById('result-count').textContent, /^7–/u);

  input.value = 'DNA';
  input.dispatchEvent(new window.Event('input'));
  const dnaPaths = [...list.children].map(item => new URL(item.querySelector('a').href).pathname.replace('/Web-Sinh-VTK/', './'));
  assert.equal(dnaPaths[0], './kien-thuc/dna.html');
  assert.deepEqual(dnaPaths.slice(1, 4), topicPages.map(page => page.path));
});

test('collects relevant passages with real offsets for questions without an exact phrase match', () => {
  const related = createRelatedSearch(pages);
  for (const [query, word] of [
    ['King thực hiện thí nghiệm cùng ai?', 'Briggs'],
    ['Năm 1962 có nghiên cứu gì?', 'John Gurdon'],
    ['Cái nắp che đầu nhiễm sắc thể là thứ gì?', 'Telomere'],
  ]) {
    assert.deepEqual(search(query), []);
    const candidates = related(query, 9);
    assert(candidates.length <= 9);
    assert(candidates.some(candidate => candidate.text.includes(word)), query);
    for (const { result } of candidates) {
      assert.equal(result.text, pages.find(page => page.path === result.path).blocks[result.block].text);
    }
  }
});

test('shows useful results even when the model cannot start', async (t) => {
  const { study, window } = await openSearch(t);
  let starts = 0;
  const model = { start: () => { starts++; return null; } };
  initSiteSearch(async () => study, [], model);
  const input = document.getElementById('search-query');
  const list = document.getElementById('search-result-list');
  const enter = value => {
    input.value = value;
    input.dispatchEvent(new window.Event('input'));
  };
  enter('retrovirus là gì');
  for (let i = 0; !list.children.length && i < 100; i++) await delay(5);
  assert.match(list.querySelector('a')?.href, /retrovirus\.html#tim-chu-/u);
  assert.match(list.querySelector('.search-result-snippet')?.textContent, /^Retrovirus là một nhóm/u);

  for (const query of ['king làm với ai', 'king lam voi ai', 'Ai từng hợp tác với King?']) {
    enter(query);
    const result = list.querySelector('a');
    assert.match(result?.href, /cong-nghe-nhan-dong\.html#tim-chu-/u, query);
    assert.match(result.querySelector('mark')?.textContent, /^Năm 1952: Briggs và King/u, query);
  }

  enter('Đầu mút nhiễm sắc thể được bảo vệ bởi gì?');
  assert.match(list.querySelector('a')?.href, /telomerase\.html#tim-chu-/u);
  assert.match(list.querySelector('mark')?.textContent, /Telomere giúp bảo vệ/u);

  enter('Năm 1962 có nghiên cứu gì?');
  assert.match(list.querySelector('a')?.textContent, /1962: John Gurdon/u);
  assert(!list.textContent.includes('Dolly'));
  await delay(325);
  assert.match(list.querySelector('a')?.textContent, /1962: John Gurdon/u);
  assert.equal(starts, 0);
});

test('uses the shared model only for misses and discards late suggestions after the query changes', async (t) => {
  const { study, window } = await openSearch(t);
  let loads = 0;
  const pending = [];
  const session = createModelSession(async () => {
    loads++;
    return {
      createChatCompletion(options) {
        return new Promise(resolve => pending.push({ ...options, resolve }));
      },
    };
  });
  initSiteSearch(async () => study, [], session);
  const input = document.getElementById('search-query');
  const list = document.getElementById('search-result-list');
  const enter = value => {
    input.value = value;
    input.dispatchEvent(new window.Event('input'));
  };
  const waitUntil = async predicate => {
    for (let i = 0; !predicate() && i < 100; i++) await delay(10);
    assert(predicate());
  };
  const choose = (options, pattern) => {
    assert.match(options.messages[0].content, /cách diễn đạt khác/u);
    const option = options.messages[1].content.split('\n').find(line => /^\d+\./u.test(line) && pattern.test(line));
    assert(option);
    options.resolve({ choices: [{ message: { content: option[0] } }] });
  };

  enter('RNA');
  await waitUntil(() => list.querySelector('a[href*="rna.html#tim-chu-"]'));
  assert.equal(loads, 0);

  enter('Cái nắp che đầu nhiễm sắc thể là thứ gì?');
  await waitUntil(() => pending.length === 1);
  choose(pending[0], /Telomere là vùng DNA/u);
  await waitUntil(() => list.querySelector('a[href*="nhiem-sac-the.html#tim-chu-"]'));
  const result = list.querySelector('a');
  const location = new URL(result.href);
  const [index, start, end] = location.hash.slice('#tim-chu-'.length).split('-').map(Number);
  const page = pages.find(page => location.pathname.endsWith(page.path.slice(1)));
  assert.equal(result.querySelector('mark').textContent, page.blocks[index].text.slice(start, end));

  enter('Cái nắp che đầu nhiễm sắc thể là thứ gì?');
  await waitUntil(() => pending.length === 2);
  enter('DNA');
  assert(pending[1].abortSignal.aborted);
  choose(pending[1], /Telomere là vùng DNA/u);
  await delay(0);
  assert.match(list.querySelector('a').href, /dna\.html#tim-chu-/u);

  enter('Xe buýt đi đến nhà ga nào?');
  await waitUntil(() => pending.length === 3);
  pending[2].resolve({ choices: [{ message: { content: '0' } }] });
  await delay(0);
  assert.equal(list.children.length, 0);
  assert.equal(document.getElementById('result-count').textContent, 'Không tìm thấy từ hoặc cụm từ phù hợp.');
  assert.equal(loads, 1);
});
