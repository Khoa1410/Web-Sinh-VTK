import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { articlePath, articles } from '../web/src/library/content.js';
import {
  candidatePassages, collectAnswerContext, expandComparisonFollowUp, extractPassages, findSectionsMentioning,
  resolveSupportFollowUp, selectDirectExcerpt, selectKeywordExcerpt, selectRelatedSection, splitSupportQuestion, supportContext,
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

test('answers a single subject from the matching table cell', () => {
  for (const [question, text] of [
    ['Đầu vào của phiên mã ngược là gì?', 'Phiên mã ngược · Khuôn — RNA'],
    ['phien ma nguoc cho ra cai gi?', 'Phiên mã ngược · Sản phẩm — DNA'],
    ['Enzym nào xúc tác quá trình phiên mã ngược?', 'Phiên mã ngược · Enzyme — Reverse transcriptase'],
    ['Phiên mã ngược được xúc tác bởi enzyme nào?', 'Phiên mã ngược · Enzyme — Reverse transcriptase'],
    ['Phiên mã xảy ra theo chiều nào?', 'Phiên mã · Chiều chuyển đổi — DNA → RNA'],
  ]) {
    const answer = selectDirectExcerpt(question, candidatePassages(question, passages));
    assert.equal(answer?.text, text);
    assert.equal(answer.href, comparisonPath);
  }
  const negative = 'Phiên mã ngược không tạo ra gì?';
  const candidates = candidatePassages(negative, passages);
  assert.equal(selectDirectExcerpt(negative, candidates), null);
  assert.equal(selectKeywordExcerpt(negative, candidates), null);
});

test('follows a criterion, a subject switch, and a comparison across turns', () => {
  let context;
  for (const [question, expected] of [
    ['Phiên mã ngược dùng khuôn gì?', 'Phiên mã ngược · Khuôn — RNA'],
    ['Còn sản phẩm?', 'Phiên mã ngược · Sản phẩm — DNA'],
    ['Còn phiên mã?', 'Phiên mã · Sản phẩm — RNA'],
    ['Vậy chất xúc tác là gì?', 'Phiên mã · Enzyme — RNA polymerase'],
    ['Nó khác phiên mã ngược ra sao?', 'Khuôn — Phiên mã: DNA · Phiên mã ngược: RNA'],
    ['Vậy khuôn?', 'Khuôn — Phiên mã: DNA · Phiên mã ngược: RNA'],
  ]) {
    const resolved = resolveSupportFollowUp(question, context, passages);
    const answer = selectDirectExcerpt(resolved, candidatePassages(resolved, passages));
    assert.equal(answer?.text.split('\n')[0], expected);
    context = supportContext(resolved, [answer], passages);
  }
  assert.equal(resolveSupportFollowUp('Còn giá thành thì sao?', context, passages), 'Còn giá thành thì sao?');
  assert.equal(resolveSupportFollowUp('Hôm nay trời có mưa không?', context, passages), 'Hôm nay trời có mưa không?');
});

test('uses the matching section summary for applications or limitations', () => {
  for (const [question, anchor] of [
    ['Phiên mã ngược dùng để làm gì?', '#ung-dung-thuc-tien'],
    ['Ứng dụng của phiên mã ngược là gì?', '#ung-dung-thuc-tien'],
    ['Nhân bản có những nhược điểm gì?', '#tac-hai-va-han-che'],
  ]) {
    const answer = selectDirectExcerpt(question, candidatePassages(question, passages));
    assert.ok(answer?.href.endsWith(anchor), question);
    assert.equal(answer.kind, 'overview');
  }
});

test('combines the explanation of both techniques from the relationship section', () => {
  const path = articlePath('y-nghia-phien-ma-nguoc') + '#moi-lien-he';
  for (const question of [
    'mối liên hệ giữa phiên mã ngược với công nghệ nhân dòng là gì vậy',
    'Nhan dong va phien ma nguoc lien quan the nao?',
    'Phiên mã ngược có vai trò gì trong công nghệ nhân dòng gen?',
    'Vì sao phiên mã ngược quan trọng trong công nghệ nhân dòng?',
  ]) {
    const candidates = candidatePassages(question, passages);
    const answer = selectDirectExcerpt(question, candidates);
    assert.equal(answer?.href, path, question);
    assert.match(answer.text, /Phiên mã ngược.*mRNA.*cDNA/);
    assert.match(answer.text, /Nhân dòng|nhân dòng/);
    assert.match(answer.text, /nhiều bản sao/);
  }
  const narrow = 'Mối liên hệ giữa phiên mã ngược và công nghệ nhân dòng về tốc độ là gì?';
  assert.notEqual(selectDirectExcerpt(narrow, candidatePassages(narrow, passages))?.kind, 'relationship');
});

test('resolves references to the last grounded topic when locating sections', () => {
  const question = 'cDNA là gì?';
  const answer = selectDirectExcerpt(question, candidatePassages(question, passages));
  assert.ok(answer);
  const context = supportContext(question, [answer], passages);
  const resolved = resolveSupportFollowUp('Nó nằm ở mục nào?', context, passages);
  assert.deepEqual(findSectionsMentioning(resolved, passages), findSectionsMentioning('cDNA nằm ở mục nào?', passages));
  const independent = 'Nhân dòng tế bào là gì?';
  assert.equal(resolveSupportFollowUp(independent, context, passages), independent);
  assert.match(resolveSupportFollowUp('Vai trò của nó là gì?', context, passages), /^cDNA /);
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
  const definition = 'cDNA là gì về mặt khái niệm?';
  assert.deepEqual(candidatePassages(definition, passages), []);
  assert.ok(candidatePassages(definition, passages, { allowPartial: true }).some(passage => passage.focus === 'cDNA'));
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
      assert.ok(prompt.includes(`\n1. [${excerpt.title} / ${excerpt.heading}] ${excerpt.text}\n`));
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
