// Các ca kiểm thử tìm kiếm dùng nội dung HTML hiện tại của web.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { articlePath, articles } from '../web/src/library/content.js';
import { linkKnowledgeTerms } from '../web/src/library/knowledge-links.js';
import { createSiteSearch, normalizeSearchText } from '../web/src/library/search.js';
import { readSearchBlocks, searchFragment } from '../web/src/library/search-target.js';

const source = new URL('../web/', import.meta.url);
const pages = await Promise.all([
  { title: 'Trang chủ', path: './index.html' },
  ...articles.map(({ slug, title }) => ({ title, path: articlePath(slug) })),
].map(async page => {
  const html = await readFile(new URL(page.path, source), 'utf8');
  const { document } = new JSDOM(html).window;
  return { ...page, blocks: readSearchBlocks(document) };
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
