import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { articlePath, createStudyPageLoader } from '../web/src/library/content.js';
import { initSupportChat } from '../web/src/support/chat.js';
import {
  candidatePassages, collectAnswerContext, coversRelationship, expandComparisonFollowUp, extractPassages, findConceptConnection,
  findFunctionalExcerpt, findRelatedSections, findSectionsMentioning, reasoningPassages,
  resolveSupportFollowUp, selectDefinitionComparison, selectDirectExcerpt, selectKeywordExcerpt, splitSupportQuestion, supportContext,
} from '../web/src/support/knowledge.js';
import { chooseExcerpts, createModelSession, describeModelError, readSelection } from '../web/src/support/model.js';

const source = new URL('../web/', import.meta.url);
const loadStudyPages = createStudyPageLoader();
const realFetch = globalThis.fetch;
const realParser = globalThis.DOMParser;
globalThis.fetch = async path => new Response(await readFile(new URL(path, source), 'utf8'));
globalThis.DOMParser = new JSDOM().window.DOMParser;
const study = await loadStudyPages();
globalThis.fetch = realFetch;
globalThis.DOMParser = realParser;
assert.equal(study.complete, true);
const passages = study.pages.flatMap(page => extractPassages(page.document, page));

const comparisonPath = articlePath('phien-ma-nguoc') + '#phan-biet';
const definitionPath = articlePath('cong-nghe-nhan-dong') + '#nhan-dong-te-bao';
const historyPath = articlePath('cong-nghe-nhan-dong') + '#khai-niem-va-lich-su';
const protectionQuestion = 'Đầu mút nhiễm sắc thể được bảo vệ bởi gì?';
const partialQuestion = 'Phiên mã ngược giúp lưu lại thông tin RNA dưới dạng nào để hình dung?';
const paraphrasedQuestion = 'Telomerase giữ cho nhiễm sắc thể khỏi hao hụt bằng cách nào?';

function setBrowserGlobals(t, home, globals) {
  const { document, location, history, DOMParser, NodeFilter } = home.window;
  for (const [key, value] of Object.entries({ document, window: home.window, location, history, DOMParser, NodeFilter, ...globals })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => { if (original) Object.defineProperty(globalThis, key, original); else delete globalThis[key]; });
  }
  t.after(() => home.window.close());
}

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

test('finds events by a stated year or decade without requiring the question wording in the article', () => {
  for (const [question, evidence] of [
    ['Năm 1962 có nghiên cứu gì?', /^Năm 1962: John Gurdon chứng minh/u],
    ['1962 co su kien nao', /^Năm 1962: John Gurdon/u],
    ['Năm 1962 John Gurdon đã chứng minh điều gì?', /^Năm 1962: John Gurdon/u],
    ['Có gì nổi bật vào năm 1996?', /^Năm 1996: Cừu Dolly/u],
    ['Còn năm 1996 thì sao?', /^Năm 1996: Cừu Dolly/u],
    ['Thập niên 1970 có nghiên cứu gì?', /^Những năm 1970–1980:/u],
  ]) {
    const answer = selectDirectExcerpt(question, candidatePassages(question, passages));
    assert.equal(answer?.href, historyPath, question);
    assert.match(answer.text, evidence, question);
  }
  for (const question of ['Năm 1962 có nghiên cứu gì về virus?', 'Năm 1970 có nghiên cứu gì?', 'Năm 1963 có nghiên cứu gì?']) {
    assert.deepEqual(candidatePassages(question, passages, { allowPartial: true }), [], question);
  }
});

test('infers the other participant from a single documented historical event', () => {
  for (const [question, answer] of [
    ['King thực hiện thí nghiệm cùng ai?', 'Briggs.'],
    ['king làm với ai', 'Briggs.'],
    ['king lam thi nghiem voi ai', 'Briggs.'],
    ['Ai thực hiện thí nghiệm cùng King?', 'Briggs.'],
    ['Ai đã cùng King tiến hành thí nghiệm?', 'Briggs.'],
    ['Briggs cộng tác với ai?', 'King.'],
    ['Ai thực hiện thí nghiệm chuyển nhân ở ếch?', 'Briggs và King.'],
    ['Ai là người thực hiện thí nghiệm chuyển nhân ở ếch?', 'Briggs và King.'],
  ]) {
    const passage = selectDirectExcerpt(question, candidatePassages(question, passages));
    assert.equal(passage?.text.split('\n')[0], answer, question);
    assert.equal(passage.href, historyPath);
    assert.match(passage.text, /Năm 1952: Briggs và King/);
  }
  for (const question of ['King thực hiện thí nghiệm cùng ai ở chuột?', 'King thực hiện thí nghiệm cùng ai năm 1962?',
    'John Gurdon thực hiện thí nghiệm cùng ai?', 'Ai thực hiện thí nghiệm cùng King ở Paris?']) {
    assert.deepEqual(candidatePassages(question, passages, { allowPartial: true }), [], question);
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
  assert.deepEqual(findRelatedSections('Hôm nay trời có mưa không?', passages), []);
  assert.deepEqual(findRelatedSections('Bún bò ngon ở đâu?', passages), []);
  assert.deepEqual(findRelatedSections('Mình đi du lịch Hội An khi nào?', passages), []);
  assert.equal(findRelatedSections('Phiên mã và phiên mã ngược khác nhau về tốc độ thế nào?', passages)[0]?.href, comparisonPath);
});

test('finds new lessons and ranks clickable related sections for questions outside the lessons', () => {
  for (const [question, slug] of [
    ['Intron và exon là gì?', 'intron-exon'], ['Telomerase là gì?', 'telomerase'], ['Retrovirus là gì?', 'retrovirus'],
  ]) {
    const direct = selectDirectExcerpt(question, candidatePassages(question, passages));
    assert.equal(direct?.href, `./kien-thuc/${slug}.html#noi-dung`, question);
  }

  const suggestions = findRelatedSections('Cho mình hỏi telomerse được phát hiện chính xác năm nào?', passages);
  assert.match(suggestions[0]?.href, /\.\/kien-thuc\/telomerase\.html#/u);
  assert.ok(suggestions.length <= 3);
  assert.equal(new Set(suggestions.map(result => result.sectionHref)).size, suggestions.length);
  const comparison = selectDefinitionComparison('Intron và exon khác gì?', passages);
  assert.deepEqual(comparison.map(answer => answer.href).sort(), [
    './kien-thuc/intron-exon.html#exon', './kien-thuc/intron-exon.html#intron',
  ]);
  assert.deepEqual(selectDefinitionComparison('Intron và exon khác nhau về chiều dài ra sao?', passages), []);
});

test('shows grounded follow-ups or related links in the homepage without waiting for the model', async (t) => {
  const home = new JSDOM(await readFile(new URL('./index.html', source), 'utf8'), { url: 'https://example.test/Web-Sinh-VTK/' });
  const { document, Event } = home.window;
  const requests = [];
  setBrowserGlobals(t, home, { isSecureContext: false,
    fetch: async path => {
      requests.push(path);
      return new Response(await readFile(new URL(path, source), 'utf8'));
    },
  });
  await import('../web/src/main.js');

  const form = document.getElementById('support-form');
  const question = document.getElementById('support-question');
  const log = document.getElementById('support-log');
  async function ask(text) {
    question.value = text;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const send = form.querySelector('button');
    for (let i = 0; send.disabled && i < 100; i++) await delay(10);
    assert.equal(send.disabled, false);
    return log.lastElementChild;
  }
  const first = await ask('Telomerase là gì?');
  assert.match(first.textContent, /Telomerase là enzyme/);
  const followUp = await ask('Nó giúp gì?');
  assert.match(followUp.querySelector('.support-source').href, /\/Web-Sinh-VTK\/kien-thuc\/telomerase\.html#vai-tro$/u);
  const protection = await ask(protectionQuestion);
  assert.match(protection.textContent, /Telomere giúp bảo vệ đầu mút/u);
  assert.match(protection.querySelector('.support-citation').href, /\/kien-thuc\/telomerase\.html#telomere$/u);
  const related = await ask('Telomerase được phát hiện năm nào?');
  assert(related.matches('.support-results'));
  assert.match(related.querySelector('a').href, /\/Web-Sinh-VTK\/kien-thuc\/telomerase\.html#/u);
  assert.equal(related.querySelector('.support-message'), null);
  const unrelated = await ask('Bún bò ngon ở đâu?');
  assert.equal(unrelated.querySelector('a').getAttribute('href'), '#tim-kiem');
  const newTopic = await ask('Retrovirus được phát hiện năm nào?');
  assert(newTopic.matches('.support-results'));
  const newDefinition = await ask('Nó là gì?');
  assert.match(newDefinition.textContent, /Retrovirus là một nhóm virus/);

  const connection = await ask('Exon liên quan thế nào với nucleotide?');
  assert.match(connection.textContent, /RNA là khái niệm nối hai ý dưới đây/);
  const citations = [...connection.querySelectorAll('.support-citation')];
  assert.deepEqual(citations.map(citation => citation.textContent), ['[1]', '[2]']);
  assert.match(citations[0].href, /intron-exon\.html#exon$/u);
  assert.match(citations[1].href, /nucleotide\.html#noi-dung$/u);

  const introduction = await ask('RNA là gì?');
  const details = await ask('Nói rõ hơn đi');
  assert(details.querySelectorAll('.support-citation').length > introduction.querySelectorAll('.support-citation').length);
  assert.match(details.textContent, /RNA vận chuyển/);
  const fact = await ask('Đầu vào của phiên mã ngược là gì?');
  assert.match(fact.textContent, /Phiên mã ngược dùng RNA làm khuôn\./u);
  const historian = await ask('King thực hiện thí nghiệm cùng ai?');
  assert.match(historian.textContent, /Briggs\.\s*Năm 1952: Briggs và King/u);
  assert(historian.querySelector('.support-citation').href.endsWith(historyPath.slice(1)));
  const year = await ask('Năm 1962 có nghiên cứu gì?');
  assert.match(year.textContent, /Năm 1962: John Gurdon chứng minh/u);
  assert(year.querySelector('.support-citation').href.endsWith(historyPath.slice(1)));

  const search = document.getElementById('search-query');
  search.value = 'RNA của chính nó';
  search.dispatchEvent(new Event('input'));
  const result = '#search-result-list a[href*="telomerase.html#tim-chu-"]';
  for (let i = 0; !document.querySelector(result) && i < 100; i++) await delay(10);
  assert(document.querySelector(result));
  assert.equal(requests.filter(path => path === './kien-thuc/telomerase.html').length, 1);
});

test('matches functional questions in either direction and distinguishes nearby concepts', () => {
  for (const question of [protectionQuestion, 'Đầu mút NST được cái gì bảo vệ?',
    'Cấu trúc nào giúp bảo vệ đầu mút của nhiễm sắc thể?', 'dau mut nhiem sac the duoc bao ve boi gi']) {
    const answer = findFunctionalExcerpt(question, passages);
    assert.match(answer?.text, /^Telomere giúp bảo vệ đầu mút/u, question);
    assert.equal(answer.href, './kien-thuc/telomerase.html#telomere');
  }
  const storage = findFunctionalExcerpt('Phân tử nào lưu trữ thông tin di truyền?', passages);
  assert.match(storage?.text, /^DNA, /u);
  assert.equal(findFunctionalExcerpt('Đầu mút nhiễm sắc thể được vận chuyển bởi gì?', passages), null);
  assert.equal(findFunctionalExcerpt('Cái gì không bảo vệ đầu mút nhiễm sắc thể?', passages), null);
});

test('retries an unanswered question after loading and replaces the related links with cited evidence', async (t) => {
  const home = new JSDOM(await readFile(new URL('./index.html', source), 'utf8'), {
    url: 'https://example.test/Web-Sinh-VTK/', pretendToBeVisual: true,
  });
  const { document, Event } = home.window;
  setBrowserGlobals(t, home, { isSecureContext: true, Worker: class {} });
  let finishLoading;
  const ready = new Promise(resolve => { finishLoading = resolve; });
  const session = createModelSession(() => ready);
  const initialLoad = session.start();
  assert.equal(session.start(), initialLoad);
  initSupportChat(async () => study, session);

  const form = document.getElementById('support-form');
  const input = document.getElementById('support-question');
  const send = form.querySelector('button');
  const log = document.getElementById('support-log');
  input.value = paraphrasedQuestion;
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  for (let i = 0; send.disabled && i < 100; i++) await delay(10);
  assert.equal(send.disabled, false);
  assert(log.lastElementChild.matches('.support-results'));

  let calls = 0;
  finishLoading({
    async createChatCompletion({ messages, chat_template_kwargs }) {
      calls++;
      assert.equal(chat_template_kwargs.enable_thinking, true);
      const evidence = /^([1-9])\. \[Telomerase \/ Vai trò của telomerase\] Telomerase chứa cả thành phần protein và RNA\./mu.exec(messages[1].content);
      assert.ok(evidence, 'includes the mechanism from the expanded Telomerase lesson');
      return { choices: [{ message: { content: evidence[1] } }] };
    },
    async exit() {},
  });
  for (let i = 0; !log.querySelector('.support-citation') && i < 100; i++) await delay(10);
  assert.equal(calls, 1);
  assert.equal(log.querySelectorAll('.support-message.from-user').length, 1);
  assert.equal(log.querySelector('.support-results'), null);
  assert(log.querySelector('.support-citation'));
  assert.match(log.lastElementChild.textContent, /Phần RNA cung cấp khuôn để bổ sung/u);
  assert.equal(send.disabled, false);
});

test('keeps partial matches separate from answers supported by the text', () => {
  const question = partialQuestion;
  const candidates = candidatePassages(question, passages, { allowPartial: true });
  assert.ok(candidates.length);
  assert.deepEqual(candidatePassages(question, passages), []);
  assert.equal(selectKeywordExcerpt(question, candidates), null);
  const definition = 'cDNA là gì về mặt khái niệm?';
  assert.deepEqual(candidatePassages(definition, passages), []);
  assert.ok(candidatePassages(definition, passages, { allowPartial: true }).some(passage => passage.focus === 'cDNA'));
  assert.deepEqual(candidatePassages('Chó Dolly được nhân bản năm nào?', passages, { allowPartial: true }), []);
  assert.deepEqual(reasoningPassages('Chó Dolly được nhân bản năm nào?', passages, 9), []);
  assert.deepEqual(candidatePassages(paraphrasedQuestion, passages), []);
  assert.equal(selectKeywordExcerpt(paraphrasedQuestion, candidatePassages(paraphrasedQuestion, passages, { allowPartial: true })), null);
  const supplemental = reasoningPassages(paraphrasedQuestion, passages, 9);
  assert(supplemental.some(passage => passage.href === './kien-thuc/telomerase.html#vai-tro'
    && passage.text.includes('Phần RNA cung cấp khuôn')));
});

test('uses both cited lessons to connect concepts and keeps unsupported facets as search results', () => {
  const connection = findConceptConnection('Giải thích đầy đủ mối liên hệ giữa exon và nucleotide', passages);
  assert.equal(connection[0]?.bridge, 'RNA');
  assert.deepEqual(connection.map(answer => answer.href).sort(), [
    './kien-thuc/intron-exon.html#exon', './kien-thuc/nucleotide.html#noi-dung',
  ]);
  const question = 'Cắt nối thay thế liên quan thế nào tới cDNA?';
  const primary = findConceptConnection(question, passages);
  assert.equal(primary[0]?.href, './kien-thuc/intron-exon.html#cat-noi');
  assert(collectAnswerContext(question, primary, passages).some(detail => detail.href.endsWith('#y-nghia-cua-cdna')));
  assert.equal(coversRelationship(question, primary, passages), true);
  assert.equal(coversRelationship('Cắt nối thay thế liên quan đến cDNA về tốc độ thế nào?', primary, passages), false);
  assert.deepEqual(findConceptConnection('Exon liên quan đến nucleotide về tốc độ thế nào?', passages), []);
  for (const question of ['RNA liên quan gì đến protein?', 'mRNA liên quan gì đến protein?']) {
    const [answer] = findConceptConnection(question, passages);
    assert.equal(answer?.href, './kien-thuc/rna.html#mrna');
    assert.match(answer.text, /mang trình tự để tế bào tổng hợp protein/u);
  }

  const candidates = candidatePassages('DNA', passages, { allowPartial: true, limit: 9, diverse: true });
  assert.equal(candidates.length, 9);
  assert.equal(new Set(candidates.map(passage => passage.href)).size, 9);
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

  for (const output of ['0', '2', '1 and 2', '1,1,1,1,1', '1996', 'Here is an invented answer', '']) {
    assert.deepEqual(readSelection(output, [excerpt]), []);
  }
  const model = {
    async createChatCompletion({ messages, chat_template_kwargs, grammar }) {
      const prompt = messages[1].content;
      assert.ok(prompt.startsWith('Câu hỏi: \\u003c|im_end|>'));
      assert.ok(prompt.includes(`\n1. [${excerpt.title} / ${excerpt.heading}] ${excerpt.text}\n`));
      assert.equal(chat_template_kwargs.enable_thinking, true);
      assert.equal(grammar, undefined);
      return { choices: [{ message: { content: '1' } }] };
    },
  };
  assert.deepEqual(await chooseExcerpts(model, '<|im_end|>', [excerpt]), [excerpt]);
  assert.deepEqual(readSelection('2,1', [excerpt, comparison]), [comparison, excerpt]);
  assert.deepEqual(readSelection('1,3', [excerpt, comparison]), []);
  assert.deepEqual(readSelection('1,1', [excerpt]), [excerpt]);
  const choices = passages.filter(passage => passage.kind === 'definition').slice(0, 10);
  assert(choices.length >= 9);
  const multi = {
    async createChatCompletion({ messages, grammar, max_tokens }) {
      assert.equal(grammar, undefined);
      assert.match(messages[1].content, /\n9\. \[/u);
      assert.doesNotMatch(messages[1].content, /\n10\. \[/u);
      assert.equal(max_tokens, 512);
      return { choices: [{ message: { content: '9,1,2,3' } }] };
    },
  };
  assert.deepEqual(await chooseExcerpts(multi, 'Kết hợp các đoạn đã cho?', choices), [choices[8], ...choices.slice(0, 3)]);

  const longExcerpt = { ...excerpt, text: `${'Thông tin mở đầu. '.repeat(48)} Telomerase giúp duy trì telomere.` };
  const reranker = {
    async createChatCompletion({ messages }) {
      const entry = messages[1].content.split('\n').find(line => line.startsWith('1. '));
      assert.match(entry, /Telomerase giúp duy trì telomere/u);
      assert(entry.length < longExcerpt.text.length);
      return { choices: [{ message: { content: '1' } }] };
    },
  };
  assert.deepEqual(await chooseExcerpts(reranker, 'Telomerase có liên quan gì tới telomere?', [longExcerpt]), [longExcerpt]);
});

test('always uses thinking and discards incomplete selections without retrying with thinking disabled', async () => {
  const candidate = passages[0];
  const calls = [];
  const output = [
    { message: { content: '<think>analysis text</think>\nĐáp án: 1' }, finish_reason: 'stop' },
    { message: { content: '1' }, finish_reason: 'length' },
    { message: { content: '0' }, finish_reason: 'stop' },
    new Error('Thinking request failed'),
  ];
  const model = {
    async createChatCompletion(options) {
      calls.push(options);
      const choice = output.shift();
      if (choice instanceof Error) throw choice;
      return { choices: [choice] };
    },
  };
  for (const expected of [[candidate], [], []]) {
    assert.deepEqual(await chooseExcerpts(model, 'Câu hỏi có nhiều căn cứ', [candidate]), expected);
  }
  await assert.rejects(chooseExcerpts(model, 'Câu hỏi có nhiều căn cứ', [candidate]), /Thinking request failed/u);
  assert.deepEqual(calls.map(({ chat_template_kwargs, max_tokens, grammar }) => [chat_template_kwargs.enable_thinking, max_tokens, Boolean(grammar)]), [
    [true, 512, false], [true, 512, false], [true, 512, false], [true, 512, false],
  ]);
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
