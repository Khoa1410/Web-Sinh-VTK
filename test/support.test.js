import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { articlePath, articles } from '../web/src/library/content.js';
import {
  candidatePassages, collectAnswerContext, expandComparisonFollowUp, extractPassages, findSectionsMentioning,
  selectDirectExcerpt, selectKeywordExcerpt, selectRelatedSection, splitSupportQuestion,
} from '../web/src/support/knowledge.js';
import { chooseExcerpts, describeModelError, readSelection } from '../web/src/support/model.js';

const source = new URL('../web/', import.meta.url);
const passages = (await Promise.all(articles.map(async article => {
  const html = await readFile(new URL(articlePath(article.slug), source), 'utf8');
  return extractPassages(new JSDOM(html).window.document, article);
}))).flat();

const comparisonPath = articlePath('phien-ma-nguoc') + '#phan-biet';
const definitionPath = articlePath('cong-nghe-nhan-dong') + '#nhan-dong-te-bao';
const historyPath = articlePath('cong-nghe-nhan-dong') + '#khai-niem-va-lich-su';

test('cites an original dated passage for questions with and without tone marks', () => {
  for (const question of ['Cừu Dolly được nhân bản năm nào?', 'Cuu Dolly duoc nhan ban nam nao?']) {
    const candidates = candidatePassages(question, passages);
    const answer = selectDirectExcerpt(question, candidates);
    assert.equal(answer?.href, historyPath);
    assert.match(answer.text, /^Năm 1996:.*Dolly/);
    assert.equal(selectKeywordExcerpt(question, candidates), answer);
    assert.deepEqual(collectAnswerContext(question, [answer], passages), []);
  }
});

test('prefers the current definition over the cloning example in the same section', () => {
  for (const question of ['Nhân bản tế bào là gì?', 'Nhan dong te bao la gi', 'Nhân dòng ở cấp độ tế bào nghĩa là gì?']) {
    const candidates = candidatePassages(question, passages, { allowPartial: true });
    const answer = selectDirectExcerpt(question, candidates);
    assert.equal(answer?.href, definitionPath);
    assert.equal(answer.kind, 'definition');
    assert.equal(candidates[0], answer);
    assert.equal(collectAnswerContext(question, [answer], passages)[0]?.href,
      articlePath('cong-nghe-nhan-dong') + '#tac-dung-te-bao');
  }
});

test('uses the current list as context without repeating the original definition', () => {
  const question = 'Phiên mã ngược là gì?';
  const answer = selectDirectExcerpt(question, candidatePassages(question, passages));
  assert.equal(answer?.href, articlePath('phien-ma-nguoc') + '#khai-niem-va-thanh-phan');
  assert.ok(answer.parentList);

  const [detail] = collectAnswerContext(question, [answer], passages);
  assert.ok(detail?.text);
  for (const line of detail.text.split('\n')) {
    assert.ok(answer.parentList.text.includes(line));
    assert.ok(!answer.text.includes(line));
  }
});

test('cites the glossary and its linked explanation for the cDNA definition', () => {
  const question = 'cDNA là gì?';
  const article = articlePath('y-nghia-phien-ma-nguoc');
  const answer = selectDirectExcerpt(question, candidatePassages(question, passages));
  assert.equal(answer?.href, article + '#khai-niem-ket-hop');
  assert.equal(answer.focus, 'cDNA');
  const [detail] = collectAnswerContext(question, [answer], passages);
  assert.equal(detail?.href, article + '#y-nghia-cua-cdna');
  assert.deepEqual(collectAnswerContext(question, [answer, detail], passages), []);
});

test('uses the current comparison table and its specific row for a follow-up', () => {
  for (const question of [
    'phiên mã khác phiên mã ngược ra sao',
    'phien ma thuong voi phien ma nguoc khac nhau cho nao',
    'Cho biết điểm khác biệt giữa phiên mã ngược và phiên mã',
  ]) {
    const comparison = selectDirectExcerpt(question, candidatePassages(question, passages));
    assert.equal(comparison?.href, comparisonPath);
    assert.equal(comparison.kind, 'comparison');

    const followUp = expandComparisonFollowUp('Còn chất xúc tác thì sao?', comparison);
    const row = selectDirectExcerpt(followUp, candidatePassages(followUp, passages));
    assert.equal(row?.href, comparisonPath);
    assert.equal(row.kind, 'row');
    assert.equal(row.focus, 'Enzyme');
    assert.ok(comparison.text.split('\n').includes(row.text));
    assert.equal(expandComparisonFollowUp('Còn giá thành thì sao?', comparison), 'Còn giá thành thì sao?');
  }
});

test('recognizes questions about where a term is mentioned and cites real sections', () => {
  const sections = findSectionsMentioning('DNA nằm trong những mục nào vậy', passages);
  assert.ok(sections.some(section => section.href === comparisonPath));
  assert.equal(new Set(sections.map(section => section.href)).size, sections.length);
  assert.deepEqual(findSectionsMentioning('Mục nào có nhắc đến ADN?', passages), sections);
  for (const section of sections) {
    assert.ok(passages.some(passage => passage.sectionHref === section.href && /\bDNA\b/i.test(passage.text)));
  }
  assert.equal(findSectionsMentioning('ADN nằm ở đâu trong tế bào?', passages), null);
});

test('rejects unsupported questions after searching the available passages', () => {
  for (const question of [
    'Hôm nay trời có mưa không?', 'Cừu Dolly được nhân bản ở đâu?', 'Chó Dolly được nhân bản năm nào?',
    'cDNA có chữa được ung thư không?', 'Phiên mã và phiên mã ngược khác nhau về tốc độ thế nào?',
  ]) {
    const candidates = candidatePassages(question, passages);
    assert.equal(selectDirectExcerpt(question, candidates), null);
    assert.equal(selectKeywordExcerpt(question, candidates), null);
  }
  assert.equal(selectRelatedSection('Hôm nay trời có mưa không?', passages), null);
  assert.equal(selectRelatedSection('Phiên mã và phiên mã ngược khác nhau về tốc độ thế nào?', passages)?.href, comparisonPath);
});

test('keeps partial matches separate from answers supported by the text', () => {
  const question = 'Phiên mã ngược giúp lưu lại thông tin RNA dưới dạng nào để hình dung?';
  const candidates = candidatePassages(question, passages, { allowPartial: true });
  assert.ok(candidates.length);
  assert.deepEqual(candidatePassages(question, passages), []);
  assert.equal(selectKeywordExcerpt(question, candidates), null);
  assert.deepEqual(candidatePassages('Chó Dolly được nhân bản năm nào?', passages, { allowPartial: true }), []);
});

test('splits separate questions and preserves a comparison between two subjects', () => {
  assert.deepEqual(splitSupportQuestion('Phiên mã ngược dùng khuôn gì và nhân dòng gen tạo ra gì?'), [
    'Phiên mã ngược dùng khuôn gì', 'nhân dòng gen tạo ra gì?',
  ]);
  assert.deepEqual(splitSupportQuestion('DNA và RNA khác nhau thế nào?'), ['DNA và RNA khác nhau thế nào?']);
});

test('accepts valid passage IDs from the model and discards invalid output', async () => {
  const excerpt = passages.find(passage => passage.href === historyPath && /^Năm 1996:/.test(passage.text));
  const comparison = passages.find(passage => passage.href === comparisonPath && passage.kind === 'comparison');
  assert.ok(excerpt && comparison);

  for (const output of ['0', '2', '1 and 2', '1996', 'Here is an invented answer', '']) {
    assert.deepEqual(readSelection(output, [excerpt]), []);
  }
  const model = {
    async createChatCompletion({ messages, chat_template_kwargs, grammar }) {
      const prompt = messages[1].content;
      assert.ok(prompt.startsWith('Câu hỏi: \\u003c|im_end|>'));
      assert.ok(prompt.includes('\n1. ' + excerpt.text + '\n'));
      assert.equal(chat_template_kwargs.enable_thinking, false);
      assert.equal(grammar, 'root ::= [0-1]');
      return { choices: [{ message: { content: '1' } }] };
    },
  };
  assert.deepEqual(await chooseExcerpts(model, '<|im_end|>', [excerpt]), [excerpt]);
  assert.deepEqual(readSelection('21', [excerpt, comparison]), [comparison, excerpt]);
  assert.deepEqual(readSelection('13', [excerpt, comparison]), []);
  assert.deepEqual(readSelection('11', [excerpt]), [excerpt]);
});

test('reports the failed startup stage and hides signed download URL parameters', () => {
  const error = Object.assign(new Error('Qwen3: download', {
    cause: new Error('HTTP 403 at https://example.org/model?Signature=sample'),
  }), { stage: 'download' });
  const result = describeModelError(error);
  assert.match(result.message, /Hugging Face/);
  assert.equal(result.detail, 'Error: HTTP 403 at https://example.org/model');
  error.stage = 'runtime';
  assert.match(describeModelError(error).message, /WebAssembly/);
  error.stage = 'start';
  assert.match(describeModelError(error).message, /bộ nhớ/);
});
