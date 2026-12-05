import { matchesTypo, normalizeSearchText } from '../library/search.js';

const clean = text => text.replace(/\s+/gu, ' ').trim();
const headingText = node => clean(node.textContent).replace(/^(?:\d+|[a-z])[.)]\s+/iu, '');
const exampleStart = /^ví dụ(?=[:\s]|$)/iu;
const detailRequest = /\b(?:noi (?:ro|ky|chi tiet) hon|giai thich (?:ro|ky|chi tiet|day du) hon|chi tiet hon|day du hon|them chi tiet)\b/gu;
const partnerQuestion = /\b(?:cung (?:voi )?ai|voi ai|ai (?:la nguoi )?(?:da )?cung(?: voi)?)\b/gu;

// Read article HTML so edits to a lesson and its anchors are reflected in chat.
export function extractPassages(document, { path, title }) {
  const passages = [];
  const base = new URL(path, 'https://site.invalid/');
  const intro = document.querySelector('main.article-document > .article-intro, article > header > .article-intro');
  if (intro) {
    const text = clean(intro.textContent);
    const href = `${path}#${intro.closest('main').id}`;
    const kind = intro.parentElement.tagName === 'MAIN' && /\bla\b/u.test(normalizeSearchText(text)) ? 'definition' : 'excerpt';
    if (text) passages.push({ title, heading: 'Giới thiệu', href, text, focus: title, sectionName: 'Giới thiệu',
      sectionHref: href, kind, sourceElement: intro });
  }
  for (const section of document.querySelectorAll(':is(article, main.article-document) > section:not(.article-sources):not(.related-topics)')) {
    const h2 = section.querySelector('h2[id]');
    if (!h2) continue;
    const sectionName = headingText(h2);
    let heading = sectionName;
    let anchor = h2.id;

    function add(text, focus = heading, kind = 'excerpt', element, subjects) {
      if (!text) return;
      const passage = {
        title, heading, href: path + '#' + (element?.id || anchor), text, focus, sectionName, kind, subjects,
        sectionHref: path + '#' + h2.id, sourceElement: element ?? section,
      };
      if (element?.dataset.answerContext) passage.contextHref = path + element.dataset.answerContext;
      if (element) {
        passage.relatedHrefs = [...element.querySelectorAll('a.article-crosslink[href]')].flatMap(link => {
          try {
            const url = new URL(link.getAttribute('href'), base);
            return url.origin === base.origin ? ['.' + url.pathname + (url.hash || '#noi-dung')] : [];
          } catch {
            return [];
          }
        });
      }
      passages.push(passage);
      return passage;
    }

    const subheadings = [...section.querySelectorAll(':scope > h3')].map(headingText);
    if (subheadings.length > 1) add(subheadings.join(' · '), sectionName, 'overview');

    if (section.querySelector(':scope > .article-flow')) {
      const explanations = [...section.querySelectorAll(':scope > h3 + p')]
        .map(paragraph => `${headingText(paragraph.previousElementSibling)} — ${clean(paragraph.textContent)}`);
      if (explanations.length > 1) add(explanations.join('\n'), sectionName, 'relationship');
    }

    for (const node of section.children) {
      if (node.tagName === 'H3') {
        heading = headingText(node);
        anchor = node.id || h2.id;
      } else if (node.tagName === 'P') {
        const text = clean(node.textContent);
        const kind = node.hasAttribute('data-definition') ? 'definition'
          : exampleStart.test(text) || exampleStart.test(heading) ? 'example' : 'excerpt';
        if (!text.endsWith(':') && !/^(?:đọc|xem) thêm\b/iu.test(text)) add(text, heading, kind, node);
      } else if (node.tagName === 'OL' || node.tagName === 'UL') {
        const items = [...node.children].map(element => ({ element, text: clean(element.textContent) }));
        // One dated event per passage keeps a name from being paired with another event's date.
        const history = items.some(({ text }) => /^(?:Năm|Những năm) \d/iu.test(text));
        const group = history ? null
          : add(items.map(({ text }) => text).join('\n'), heading, node.hasAttribute('data-definition') ? 'definition' : 'list', node);
        for (const { element, text } of items) {
          const strong = element.firstElementChild;
          const label = strong?.matches('strong, b') && text.startsWith(clean(strong.textContent))
            ? clean(strong.textContent).split(/[(:]/u)[0].trim() : '';
          const passage = add(text, label || heading, 'excerpt', element);
          if (passage && label) passage.label = label;
          if (passage && group && node.tagName === 'UL') passage.parentList = group;
        }
      } else if (node.tagName === 'TABLE') {
        const columns = [...node.querySelectorAll('thead th')].map(th => clean(th.textContent));
        const subjects = columns.length > 2 ? columns.slice(1) : undefined;
        const rows = [];
        for (const row of node.querySelectorAll('tbody tr')) {
          const [label, ...cells] = [...row.cells].map(cell => clean(cell.textContent));
          if (!label || !cells.length) continue;
          const values = cells.map((cell, i) => cells.length === 1 ? cell : columns[i + 1] + ': ' + cell);
          const text = label + ' — ' + values.join(' · ');
          const passage = add(text, label, 'row', row, subjects);
          if (subjects) passage.cells = cells;
          rows.push(text);
        }
        if (subjects) add(rows.join('\n'), heading, 'comparison', node, subjects);
      }
    }
  }
  return passages;
}

const studyPassageCache = new WeakMap();

export function readStudyPassages(study) {
  let passages = studyPassageCache.get(study);
  if (!passages) {
    passages = study.pages.flatMap(page => extractPassages(page.document, page));
    studyPassageCache.set(study, passages);
  }
  return passages;
}

// Fold common classroom terms before requiring evidence for each meaningful word.
const equivalents = [
  [/\b(reverse transcription|phien ma nguoc)\b/g, 'phienmanguoc'],
  [/\b(phien ma (thong thuong|thuong)|transcription)\b/g, 'phienma'],
  [/\bphien ma\b/g, 'phienma'],
  [/\b(nhan ban|nhan dong|cloning)\b/g, 'nhandong'],
  [/\bnhandong (?:o cap do|cap do|o) te bao\b/g, 'nhandong te bao'],
  [/\b(dna bo sung|adn bo sung)\b/g, 'cdna'],
  [/\b(adn|arn|gen)\b/g, word => ({ adn: 'dna', arn: 'rna', gen: 'gene' })[word]],
  [/\bnst\b/g, 'nhiem sac the'],
  [/\b(phan biet|diem khac biet|diem khac nhau|diem khac|khac biet|khac nhau|khac gi|khac|so sanh|so voi|doi chieu|versus|vs)\b/g, 'sosanh'],
  [/\b(ung dung|ap dung)\b/g, 'ungdung'],
  [/\b(han che|nhuoc diem|bat loi|tac hai)\b/g, 'hanche'],
  [/\b(y nghia|vai tro|chuc nang|tac dung)\b/g, 'vaitro'],
  [/\b(thanh phan|thanh to)\b/g, 'thanhphan'],
  [/\b(khai niem|dinh nghia)\b/g, 'khainiem'],
  [/\b(san pham(?: cuoi cung)?|dau ra|ket qua|(?:tao ra|cho ra|tao duoc) (?:cai )?gi)\b/g, 'sanpham'],
  [/\b(dau vao|mach khuon|vat lieu lam khuon)\b/g, 'khuon'],
  [/\b(chat xuc tac|enzym|enzim)\b/g, 'enzyme'],
  [/\b(chieu (chuyen doi|chuyen thong tin|nao|gi)|huong (truyen|chuyen) thong tin)\b/g, 'chieuchuyendoi'],
  [/\b(duoi dang|dang nao|dang gi)\b/g, 'dangkieu'],
  [/\b(luu (giu|lai|tru)|ghi lai)\b/g, 'luugiu'],
  [/\btien hanh\b/g, 'thuc hien'],
  [/\b(moi lien he|moi quan he|lien quan|lien he|ket hop|ket noi|gan voi|diem chung)\b/g, 'lienhe'],
  [/\b(tong hop|chuyen doi|chuyen|tao ra|tao)\b/g, 'tao'],
  [/\b(nguon goc tu|bat nguon tu|xuat phat tu)\b/g, 'tu'],
  [/\b(cong nghe|phuong phap|su dung|nghien cuu|vi du|ung thu|di truyen|lich su|du lich)\b/g, group => group.replace(' ', '')],
];

function canonical(text) {
  return equivalents.reduce((value, [pattern, replacement]) => value.replace(pattern, replacement), normalizeSearchText(text));
}

const stop = new Set(('a an b ban bang bay ben bi biet cac can cach cai cau chung co congnghe cua cung ' +
  'da dang day de den dieu do doi duoc giai gi giua giup hay hoac hoi khi khong la lai lam lieu ma minh mot nao nen neu nhu ' +
  'nay no nhung o phai qua qua rang ra rat sao se su tai theo the thi thich tin toi trong tren tung tu va ve voi').split(' '));
const general = new Set(['hanche', 'khainiem', 'lienhe', 'nghiencuu', 'phuongphap', 'sosanh', 'sudung', 'thanhphan', 'ungdung', 'vaitro', 'vidu']);
const labDetails = /\b(?:giao thuc|protocol|nhiet do|nong do|lieu luong|quy trinh chi tiet|huong dan thi nghiem)\b/;
const viralSubject = /\b(?:retrovirus|retrovirut|virus|virut|hiv|sars cov 2)\b/;
const engineeringAction = /\b(?:bien doi|ky thuat gay|ky thuat sua|tang doc luc|ne mien dich|tao vector|nuoi cay|lap rap|bien nap|thiet ke|thao tac|engineer|design|assemble)\b/;
export const isExperimentalRequest = text => labDetails.test(text) || (viralSubject.test(text) && engineeringAction.test(text));
const negativeStatement = /\b(?:khong|chua) (?:duoc )?(?:dung|tao|co|can|chua)\b/;

const meaningfulWords = text => text.split(' ').filter(word => word && !stop.has(word));
const tokenList = text => meaningfulWords(canonical(text));
const tokens = text => new Set(tokenList(text));

function readQuestion(question) {
  const normalized = normalizeSearchText(question);
  const years = normalized.match(/\b(?:1[5-9]|20)\d{2}\b/gu) ?? [];
  const eventYear = years.length === 1 ? Number(years[0]) : undefined;
  const decade = /\b(?:thap nien|nhung nam) \d{4}\b/u.test(normalized);
  const detailed = normalized.replace(detailRequest, '') !== normalized || /\bgiai thich day du\b/u.test(normalized);
  const withoutPartner = normalized.replace(partnerQuestion, ' ');
  const partner = withoutPartner !== normalized || /\bai\b.*\b(?:cung|voi)\b/u.test(normalized);
  const asksActor = !partner && /\bai\b/u.test(normalized)
    && /\b(?:thuc hien|tien hanh|thi nghiem|chung minh)\b/u.test(normalized);
  const requests = /\b(?:bai viet noi gi ve|cho toi biet|cho minh biet|cho biet|giai thich|giup minh|giup toi|thuat ngu|nghia la gi|la cai gi|la gi|nhu the nao|the nao|ra sao|o diem nao|diem gi|cho nao|tai sao|vi sao|ly do|nguyen nhan|nam nao|khi nao|bao gio|bao nhieu|co phai|hai congnghe|o dau|dia diem nao|loai nao|gi vay|xay ra|dien ra)\b/g;
  const subjectQuery = asksActor || partner ? withoutPartner.replace(/\bai(?: la nguoi)?\b/gu, ' ') : normalized;
  const historicalQuery = eventYear ? subjectQuery
    .replace(/^(?:(?:vay|the) )?con /u, '')
    .replace(/\b(?:nhung nam|thap nien|nam) (?=\d{4}\b)/gu, '')
    .replace(/\bvao (?=\d{4}\b)/gu, '')
    .replace(/\b(?:nghien cuu|thi nghiem|su kien|phat hien|kham pha|thanh tuu|tien bo|chuyen|dieu|viec) (?:gi|nao)\b/gu, ' ')
    .replace(/\b(?:co gi|chung minh dieu gi|tim ra dieu gi|noi bat|dang chu y)\b/gu, ' ') : subjectQuery;
  const phrased = (partner ? historicalQuery.replace(/\b(?:cong tac|hop tac|lam viec)\b/gu, '') : historicalQuery)
    .replace(detailRequest, ' ')
    .replace(/\b(?:ban co the|cho (?:minh|toi) hoi|chinh xac|cu the|day du|ky hon|chi tiet hon|mot cach)\b/g, '')
    .replace(/\bqua trinh (?=phien ma\b)/g, '')
    .replace(/\b(?:dung de lam gi|de lam gi)\b/g, 'ung dung')
    .replace(/\b(?:co tac dung gi|giup (?:gi|ich gi)|co ich gi|loi ich)\b/g, 'vai tro')
    .replace(/\b(?:quan trong|can thiet)(?= trong\b)/g, 'vai tro')
    .replace(/\b(?:chat gi xuc tac(?: cho)?|enzyme? (?:gi|nao) xuc tac(?: cho)?)\b/g, 'enzyme')
    .replace(/\bxuc tac (?:boi|nho) (?:enzyme?(?: gi| nao)?|chat (?:gi|nao))\b/g, 'enzyme')
    .replace(/\b(?:cho|lay|neu)(?= vi du\b)/g, '')
    .replace(/\b(?:dung|lay) (?:(?:cai )?gi )?(?:lam )?khuon\b/g, 'khuon');
  const words = new Set(meaningfulWords(canonical(phrased).replace(requests, ' ').trim().replace(/(?:^| )vay$/, '')));
  return {
    words, detailed, partner, asksActor, normalized, eventYear, decade,
    comparison: words.has('sosanh'),
    definition: /\b(?:la gi|la cai gi|dinh nghia|khai niem)\b/.test(normalized),
    year: /\b(?:nam nao|khi nao|bao gio)\b/.test(normalized),
    location: /\b(?:o dau|dia diem nao|nuoc nao)\b/.test(normalized),
    quantity: /\bbao nhieu\b/.test(normalized),
    why: /\b(?:tai sao|vi sao|ly do|nguyen nhan)\b/.test(normalized),
    negated: negativeStatement.test(normalized),
    overview: words.has('ungdung') || words.has('hanche') || /\b(?:nhung|cac|gom|ke ten|liet ke|so sanh|phan biet|khac gi|khac nhau|khac biet|thanh phan)\b/.test(normalized),
  };
}

export function splitSupportQuestion(question) {
  const parts = question.match(/^(.+?\?)[\s,]*(?:(?:và|va)\s+)?(\S.*)$/iu)
    ?? question.match(/^(.+?\s(?:gì|nào|thế nào|ra sao|gi|nao|the nao))\s+(?:và|va)\s+(\S.*)$/iu);
  return parts ? parts.slice(1) : [question];
}

// Questions about the site's contents use the article index, including exact mentions in tables.
export function findSectionsMentioning(question, passages) {
  const normalized = normalizeSearchText(question);
  if (isExperimentalRequest(normalized)) return null;
  const text = normalized.replace(/^(?:cho (?:minh |toi )?biet |tim |minh muon )/, '');
  const topicFirst = text.match(/^(.+?) (?:(?:duoc (?:nhac|de cap)(?: den| toi)?|nam|xuat hien|co) )?(?:o|trong) (?:nhung |cac )?(?:muc|phan|bai)(?: viet| hoc)? nao(?: vay)?$/u);
  const sectionFirst = text.match(/^(?:trong |o )?(?:nhung |cac )?(?:muc|phan|bai)(?: viet| hoc)? nao (?:co )?(?:nhac (?:den |toi )?|de cap (?:den |toi )?|noi ve |viet ve )?(.+?)(?: vay)?$/u);
  const reading = text.match(/^(?:doc|xem|tim hieu)(?: ve)? (.+?) (?:o dau trong (?:web|trang|cac bai hoc)|trong bai nao)(?: vay)?$/u);
  const subject = topicFirst?.[1] ?? sectionFirst?.[1] ?? reading?.[1];
  if (!subject) return null;
  const indexText = value => ' ' + normalizeSearchText(value).replace(/\b(adn|arn)\b/g, term => term === 'adn' ? 'dna' : 'rna') + ' ';
  const terms = subject.split(' va ').map(indexText);
  const sections = new Map();
  for (const passage of passages) {
    const href = passage.sectionHref ?? passage.href;
    let section = sections.get(href);
    if (!section) {
      section = { source: { href, title: passage.title, heading: passage.sectionName }, terms: new Set() };
      sections.set(href, section);
    }
    const body = indexText(`${passage.sectionName} ${passage.heading} ${passage.text}`);
    for (const term of terms) {
      if (body.includes(term)) section.terms.add(term);
    }
  }
  return [...sections.values()].filter(section => terms.every(term => section.terms.has(term))).map(section => section.source);
}

// A comparison table provides direct evidence when it names both subjects and covers the requested criterion.
function matchesComparison(query, passage) {
  if (!query.comparison || !passage.subjects || query.location || query.year || query.quantity || query.why || query.negated) return false;
  const { subjects, focus } = termsFor(passage);
  if (!subjects.every(subject => [...subject].every(word => query.words.has(word)))) return false;
  const names = new Set(subjects.flatMap(subject => [...subject]));
  const criteria = [...query.words].filter(word => word !== 'sosanh' && !names.has(word));
  return criteria.length
    ? passage.kind === 'row' && criteria.every(word => focus.has(word))
    : passage.kind === 'comparison';
}

const tableCriteria = new Set(['enzyme', 'khuon', 'sanpham', 'chieuchuyendoi']);
const followUpClause = text => text.replace(/^(?:(?:the|vay) )?(?:con |ve )?/, '').replace(/(?: thi sao| the nao| ra sao| vay)$/, '');

export function expandComparisonFollowUp(question, previousAnswer) {
  if (!previousAnswer?.subjects) return question;
  const followUp = followUpClause(normalizeSearchText(question));
  const { words } = readQuestion(followUp);
  if (words.size !== 1 || !tableCriteria.has([...words][0])) return question;
  return `So sánh ${previousAnswer.subjects.join(' và ')} về ${followUp}`;
}

const subjectIndexes = new WeakMap();

function subjectIndex(passages) {
  let names = subjectIndexes.get(passages);
  if (!names) {
    names = new Map();
    for (const passage of passages) {
      let labels = passage.subjects ?? [];
      if (!passage.subjects) {
        if (passage.label) labels = [passage.label];
        else if (passage.kind === 'definition' || passage.kind === 'row') labels = passage.focus.split(/\s+và\s+/iu);
        else if (canonical(passage.focus) === 'khainiem') labels = [passage.title];
      }
      for (const label of labels) {
        const key = tokenList(label).join(' ');
        if (key && !names.has(key)) names.set(key, label);
      }
    }
    subjectIndexes.set(passages, names);
  }
  return names;
}

function namedSubjects(question, passages) {
  const text = ` ${tokenList(question).join(' ')} `;
  const matches = [...subjectIndex(passages)].filter(([key]) => text.includes(` ${key} `));
  return matches.filter(([key]) => !matches.some(([other]) => other !== key && ` ${other} `.includes(` ${key} `)));
}

export function supportContext(question, answers, passages) {
  const subject = answers.length === 1 ? answers[0].subject : null;
  const subjects = subject ? [subject] : namedSubjects(question, passages).map(([, label]) => label);
  if (!answers.length && !subjects.length) return null;
  const comparison = answers.length === 1 && answers[0].subjects ? answers[0] : null;
  const { words } = readQuestion(question);
  const facets = [...words].filter(word => tableCriteria.has(word));
  const lastQuestion = answers.some(answer => answer.text) ? question.replace(/\s+Giải thích đầy đủ hơn$/u, '') : undefined;
  return { subjects, comparison, lastQuestion, facet: facets.length === 1 ? facets[0] : undefined };
}

const topicFollowUps = new Set(['ungdung', 'vaitro', 'hanche', 'thanhphan', 'khainiem', 'vidu']);
const facetLabels = { enzyme: 'enzyme', khuon: 'khuôn', sanpham: 'sản phẩm', chieuchuyendoi: 'chiều chuyển đổi' };

export function resolveSupportFollowUp(question, previous, passages) {
  if (!previous) return question;
  const comparison = expandComparisonFollowUp(question, previous.comparison);
  if (comparison !== question) return comparison;

  const normalized = normalizeSearchText(question);
  const remainder = normalized.replace(detailRequest, '').trim();
  if (previous.lastQuestion && remainder !== normalized && /^(?:(?:ban|cho minh|cho toi)\s*)?(?:di|duoc khong|nhe|a)?$/u.test(remainder)) {
    return `${previous.lastQuestion} Giải thích đầy đủ hơn`;
  }
  const rest = followUpClause(normalized);
  const [named, ...others] = namedSubjects(rest, passages);
  if (/^(?:(?:vay|the) )?con /.test(normalized) && named && !others.length && tokenList(rest).join(' ') === named[0]) {
    const facet = previous.facet && facetLabels[previous.facet];
    return facet ? `${named[1]} ${facet}` : `${named[1]} là gì?`;
  }
  if (previous.subjects.length !== 1) return question;

  const aspect = rest.replace(/^(?:no|cai do|dieu do|phan nay|cong nghe nay|qua trinh nay) /, '')
    .replace(/\b(?:cua|trong) (?:no|cong nghe nay|qua trinh nay)\b/g, ' ').trim();
  const intent = readQuestion(aspect);
  if (aspect !== rest && intent.definition && !intent.words.size) return `${previous.subjects[0]} là gì?`;
  if (aspect !== rest && ((named && (intent.comparison || intent.words.has('lienhe')))
    || /\b(?:o|trong) (?:nhung |cac )?(?:muc|phan|bai)(?: viet| hoc)? nao$/.test(aspect))) {
    return `${previous.subjects[0]} ${aspect}`;
  }
  const tableCriterion = previous.facet && [...intent.words].every(word => tableCriteria.has(word));
  if ((!named || tableCriterion) && intent.words.size && [...intent.words].every(word => tableCriteria.has(word) || topicFollowUps.has(word))) {
    return `${previous.subjects[0]} ${aspect}`;
  }
  return question;
}

const passageTerms = new WeakMap();

function termsFor(passage) {
  const cached = passageTerms.get(passage);
  if (cached) return cached;
  const text = normalizeSearchText(passage.text);
  const body = tokens(passage.text);
  if (body.has('mrna')) body.add('rna');
  if (/\b(?:tao (?:nhieu|them) ban sao|thu duoc)\b/.test(text)) body.add('sanpham');
  const entry = {
    text, body, phrase: ` ${tokenList(passage.text).join(' ')} `,
    focus: tokens(passage.focus),
    topic: tokens(passage.title),
    heading: tokens(`${passage.heading} ${passage.sectionName}`),
    subjects: passage.subjects?.map(tokens),
  };
  passageTerms.set(passage, entry);
  return entry;
}

function tableColumn(query, passage) {
  if (!passage.cells || query.comparison || query.location || query.year || query.quantity || query.why || query.negated) return -1;
  const { focus, subjects } = termsFor(passage);
  if (![...focus].every(word => query.words.has(word))) return -1;
  const requestedSubject = [...query.words].filter(word => !focus.has(word) && word !== 'khainiem');
  return subjects.findIndex(subject => requestedSubject.length === subject.size && requestedSubject.every(word => subject.has(word)));
}

function matchesOverview(query, passage) {
  if (passage.kind !== 'overview' || query.comparison || query.location || query.year || query.quantity || query.why || query.negated) return false;
  const { focus, topic } = termsFor(passage);
  const facet = [...query.words].filter(word => !topic.has(word));
  return [...topic].every(word => query.words.has(word)) && facet.length === 1
    && ['hanche', 'ungdung'].includes(facet[0]) && focus.has(facet[0]);
}

function matchesRelationship(query, passage) {
  if (passage.kind !== 'relationship' || query.comparison || query.location || query.year || query.quantity || query.negated) return false;
  if (!query.words.has('lienhe') && !query.words.has('vaitro')) return false;
  const { topic, body } = termsFor(passage);
  const concepts = [...topic].filter(word => !general.has(word));
  return concepts.length > 1 && concepts.every(word => query.words.has(word))
    && [...query.words].every(word => topic.has(word) || ['lienhe', 'vaitro', 'khainiem'].includes(word) || (word === 'gene' && body.has(word)));
}

function eventActors(query, passage) {
  if (!query.partner && !query.asksActor) return [];
  if (query.year || query.location || query.quantity || query.why || query.comparison || /\b(?:khong|chua)\b/u.test(query.normalized)) return [];
  const names = /^Năm \d{4}:\s*(.+?)\s+(?:thực hiện|tiến hành|chứng minh)\b/iu.exec(passage.text)?.[1];
  if (!names || !query.words.size || ![...query.words].every(word => termsFor(passage).body.has(word))) return [];
  const actors = names.split(/\s+(?:và|cùng với)\s+/iu);
  if (actors.some(actor => !/^(?:\p{Lu}[\p{L}\p{M}.-]*)(?: \p{Lu}[\p{L}\p{M}.-]*)*$/u.test(actor))) return [];
  if (query.asksActor) return actors;
  const mentioned = actors.filter(actor => tokenList(actor).some(word => query.words.has(word)));
  return mentioned.length === 1 ? actors.filter(actor => actor !== mentioned[0]) : [];
}

function matchesEventYear(query, passage) {
  if (query.location || query.quantity || query.why || query.comparison || /\b(?:khong|chua)\b/u.test(query.normalized)) return false;
  const label = /^(Năm|Những năm)\s+(\d{4})(?:\s*[–—-]\s*(\d{4}))?:/iu.exec(passage.text);
  if (!label) return false;
  const first = Number(label[2]);
  const period = normalizeSearchText(label[1]) !== 'nam' || Boolean(label[3]);
  if (query.decade) {
    const last = label[3] ? Number(label[3]) : first;
    if (last < query.eventYear || first > query.eventYear + 9) return false;
  } else if (period || first !== query.eventYear) {
    return false;
  }
  const { body, topic } = termsFor(passage);
  return [...query.words].every(word => word === String(query.eventYear) || body.has(word) || topic.has(word));
}

function evidenceScore(query, passage, allowPartial = false) {
  if (query.partner || query.asksActor) return eventActors(query, passage).length ? 21 : 0;
  if (query.eventYear) return matchesEventYear(query, passage) ? 20 : 0;
  if (passage.subjects) {
    if (query.comparison) return matchesComparison(query, passage) ? 20 : 0;
    return tableColumn(query, passage) >= 0 ? 19 : 0;
  }
  if (passage.kind === 'relationship') return matchesRelationship(query, passage) ? 19 : 0;
  if (matchesOverview(query, passage)) return 17;
  const { text, body, focus, topic, heading } = termsFor(passage);
  if (query.negated && !negativeStatement.test(text)) return 0;
  const words = [...query.words].filter(word => word !== 'khainiem');
  if (!words.some(word => !general.has(word))) return 0;
  if (query.location) return 0;
  const matched = words.filter(word => body.has(word) || focus.has(word) || topic.has(word) || heading.has(word));
  const bodyMatches = matched.filter(word => body.has(word) || focus.has(word));
  const incomplete = matched.length !== words.length;
  if (incomplete) {
    const anchored = query.namedTopic?.every(word => body.has(word) || focus.has(word));
    const exactDefinition = query.definition && query.namedTopic?.every(word => focus.has(word));
    if (!allowPartial || query.year || query.quantity || query.comparison || (query.definition && !exactDefinition)
        || (!anchored && bodyMatches.filter(word => !general.has(word)).length < 2)
        || matched.length * 2 < words.length) return 0;
  }
  if (passage.kind === 'overview' && (!query.overview || query.definition)) return 0;
  if (query.year && !/\b(?:1[5-9]|20)\d{2}\b/.test(passage.text)) return 0;
  if (query.quantity && !/\d/.test(passage.text)) return 0;
  if (query.why && !/\b(vi|do|nen|boi|nho)\b/.test(text)) return 0;

  // A title alone can describe dozens of passages. Require local evidence as well.
  if (!bodyMatches.length) return 0;
  let score = 0;
  for (const word of words) {
    score += body.has(word) ? 3 : 0;
    score += focus.has(word) ? 3 : 0;
    score += heading.has(word) || topic.has(word) ? 1 : 0;
  }
  score /= words.length;
  const exactFocus = words.length === focus.size && words.every(word => focus.has(word));
  if (exactFocus) score += 2;
  if (query.definition) {
    if (passage.kind === 'definition' && exactFocus) return 18;
    const asksForTerm = !words.some(word => general.has(word));
    const defines = !asksForTerm || canonical(passage.focus) === 'khainiem' || passage.kind === 'row' || /\b(?:la|goi la)\b/.test(text);
    if (!defines) return 0;
    if (passage.kind === 'row' && exactFocus) score += 3;
    if (canonical(passage.focus) === 'khainiem' && words.every(word => topic.has(word))) score += 4;
    if (passage.kind === 'example') score *= 0.5;
  }
  if (passage.kind === 'overview' && words.every(word => focus.has(word) || topic.has(word))) score += 1;
  if (passage.kind === 'list') score += query.overview ? 1.5 : -1.25;
  if (query.year) score += 2;
  return incomplete ? Math.min(3, score * matched.length / words.length) : score;
}

export function candidatePassages(question, passages, { allowPartial = false, limit = 6, diverse = false } = {}) {
  const normalized = normalizeSearchText(question);
  if (isExperimentalRequest(normalized)) return [];
  const canUsePartial = allowPartial && !/\b(?:dieu tri|thuoc|ung thu|chan doan)\b/.test(normalized);
  const query = readQuestion(question);
  if (canUsePartial) {
    const named = namedSubjects(question, passages);
    if (named.length === 1) query.namedTopic = named[0][0].split(' ');
  }
  const ranked = passages.map(passage => ({
    passage, score: evidenceScore(query, passage) || (canUsePartial ? evidenceScore(query, passage, true) * 0.5 : 0),
  }))
    .filter(entry => entry.score > 0)
    .sort((first, second) => second.score - first.score);
  const candidates = new Map();
  const locations = new Set();
  const deferred = [];
  for (const { passage } of ranked) {
    if (diverse && locations.has(passage.href)) {
      deferred.push(passage);
      continue;
    }
    locations.add(passage.href);
    const text = termsFor(passage).text;
    if (!candidates.has(text)) candidates.set(text, passage);
    if (candidates.size === limit) break;
  }
  for (const passage of deferred) {
    if (candidates.size === limit) break;
    const text = termsFor(passage).text;
    if (!candidates.has(text)) candidates.set(text, passage);
  }
  return [...candidates.values()];
}

export function selectDirectExcerpt(question, candidates) {
  const query = readQuestion(question);
  if (query.partner || query.asksActor) {
    const matches = candidates.map(passage => ({ passage, actors: eventActors(query, passage) })).filter(item => item.actors.length);
    if (matches.length !== 1) return null;
    const [{ passage, actors }] = matches;
    const name = actors.join(' và ');
    return { ...passage, kind: 'actor', text: `${name}.\n${passage.text}` };
  }
  if (query.eventYear) {
    const events = candidates.filter(passage => matchesEventYear(query, passage));
    return events.length === 1 ? events[0] : null;
  }
  if (query.comparison) return candidates.find(passage => matchesComparison(query, passage)) ?? null;
  const relationship = candidates.find(passage => matchesRelationship(query, passage));
  if (relationship) return relationship;
  for (const passage of candidates) {
    const column = tableColumn(query, passage);
    if (column === -1) continue;
    const subject = passage.subjects[column];
    const value = passage.cells[column];
    return { ...passage, subject, value, subjects: undefined, kind: 'fact', text: `${subject} · ${passage.focus} — ${value}` };
  }
  const overview = candidates.find(passage => matchesOverview(query, passage));
  if (overview) return overview;
  if (query.year && candidates.length === 1) {
    const passage = candidates[0];
    const text = tokens(passage.text);
    if (/^(?:Năm|Những năm) \d/iu.test(passage.text) && [...query.words].every(word => text.has(word))) return passage;
  }
  if (query.definition && !query.why && !query.location && !query.quantity) {
    const terms = [...query.words].filter(word => word !== 'khainiem');
    const matches = focus => terms.length > 0 && terms.length === focus.size && terms.every(word => focus.has(word));
    const definition = candidates.find(passage => passage.kind === 'definition' && matches(tokens(passage.focus)));
    if (definition) return definition;
    const articleDefinition = candidates.find(passage => passage.kind === 'excerpt' && canonical(passage.focus) === 'khainiem'
      && matches(tokens(passage.title)) && /\bla\b/.test(normalizeSearchText(passage.text)));
    return articleDefinition ?? candidates.find(passage => passage.kind === 'row' && !passage.subjects
      && matches(tokens(passage.focus))) ?? null;
  }
  return null;
}

export function selectKeywordExcerpt(question, candidates) {
  const first = candidates[0];
  const query = readQuestion(question);
  return first && !query.comparison && !query.partner && !query.asksActor && !query.eventYear && evidenceScore(query, first) >= 4 ? first : null;
}

const functionWords = 'bao ve|duy tri|xuc tac|van chuyen|luu tru|dong goi|ma hoa';
const agentSlot = '(?:(?:cai|thu|chat|thanh phan|yeu to|cau truc|phan tu|enzyme) )?(?:gi|ai|nao)';
const passiveRole = new RegExp(`^(.+?) duoc(?: (?:giup|ho tro))? (${functionWords}) (?:boi|nho) ${agentSlot}$`, 'u');
const passiveAgentFirst = new RegExp(`^(.+?) duoc ${agentSlot} (?:giup )?(${functionWords})$`, 'u');
const activeRole = new RegExp(`^${agentSlot} (?:co vai tro |giup |dung de )?(${functionWords}) (.+)$`, 'u');

function readFunctionalQuestion(question) {
  const normalized = normalizeSearchText(question);
  if (isExperimentalRequest(normalized)) return null;
  const wording = normalized.replace(/^(?:cho (?:minh|toi) hoi |cho (?:minh|toi) biet )/u, '').replace(/ (?:vay|nhi|a)$/u, '');
  const passive = passiveRole.exec(wording) ?? passiveAgentFirst.exec(wording);
  const active = passive ? null : activeRole.exec(wording);
  if (!passive && !active) return null;
  const target = tokenList(passive?.[1] ?? active[2]).join(' ');
  const action = tokenList(passive?.[2] ?? active[1]).join(' ');
  return target && action ? { target, action } : null;
}

export function findFunctionalExcerpt(question, passages) {
  const role = readFunctionalQuestion(question);
  if (!role) return null;
  const { target, action } = role;

  let best = null;
  let bestScore = 0;
  for (const passage of passages) {
    if (!['excerpt', 'definition', 'list'].includes(passage.kind)) continue;
    for (const sentence of passage.text.split(/\n+|(?<=[.!?])\s+/u)) {
      if (/\b(?:khong|chua)\b/u.test(normalizeSearchText(sentence))) continue;
      const text = ` ${tokenList(sentence).join(' ')} `;
      if (!text.includes(` ${target} `) || !text.includes(` ${action} `)) continue;
      const direct = text.includes(` ${action} ${target} `);
      const explicitAgent = text.includes(` ${target} ${action} boi `) || text.includes(` ${target} ${action} nho `);
      // A sentence must state the function, with the target either next to the verb or with its agent named.
      if (!direct && !explicitAgent) continue;
      const score = (direct ? 4 : 2) + (passage.kind === 'list' ? 0 : 1) + 100 / (sentence.length + 100);
      if (score > bestScore) {
        best = { ...passage, text: sentence };
        bestScore = score;
      }
    }
  }
  return best;
}

export function reasoningPassages(question, passages, limit) {
  const ranked = candidatePassages(question, passages, { allowPartial: true, limit, diverse: true });
  const normalized = normalizeSearchText(question);
  const query = readQuestion(question);
  if (isExperimentalRequest(normalized) || /\b(?:dieu tri|thuoc|ung thu|chan doan)\b/u.test(normalized)
    || query.year || query.eventYear || query.quantity || query.location || query.partner || query.asksActor || query.negated) return ranked;

  const names = namedSubjects(question, passages).map(([key]) => key);
  if (!names.length) return ranked;
  const mentionsSubject = passage => {
    const { phrase, focus } = termsFor(passage);
    return names.some(name => phrase.includes(` ${name} `) || [...focus].join(' ') === name);
  };
  const candidates = [...ranked, ...findRelatedSections(question, passages)].filter(mentionsSubject);
  return [...new Map(candidates.map(passage => [passage.text, passage])).values()].slice(0, limit);
}

export function selectDefinitionComparison(question, passages) {
  if (isExperimentalRequest(normalizeSearchText(question))) return [];
  const query = readQuestion(question);
  if (!query.comparison || query.year || query.location || query.quantity || query.why || query.negated) return [];
  const subjects = namedSubjects(question, passages);
  if (subjects.length !== 2) return [];
  const names = new Set(subjects.flatMap(([key]) => key.split(' ')));
  if ([...query.words].some(word => word !== 'sosanh' && !names.has(word))) return [];
  const definitions = subjects.map(([key]) => passages.find(passage => passage.kind === 'definition'
    && tokenList(passage.focus).join(' ') === key));
  return definitions.every(Boolean) ? definitions : [];
}

export function findConceptConnection(question, passages) {
  if (isExperimentalRequest(normalizeSearchText(question))) return [];
  const query = readQuestion(question);
  if (!query.words.has('lienhe') || query.comparison || query.year || query.location || query.quantity || query.negated) return [];

  const subjects = namedSubjects(question, passages);
  if (subjects.length !== 2) return [];
  const wording = ` ${tokenList(question).join(' ')} `;
  subjects.sort(([a], [b]) => wording.indexOf(` ${a} `) - wording.indexOf(` ${b} `));
  const [[first], [second]] = subjects;
  const terms = new Set([...first.split(' '), ...second.split(' '), 'lienhe', 'khainiem']);
  if ([...query.words].some(word => !terms.has(word))) return [];

  const entries = passages.filter(passage => ['excerpt', 'definition', 'row', 'list'].includes(passage.kind) && !passage.subjects)
    .map(passage => {
      const { phrase, focus, topic } = termsFor(passage);
      return { passage, phrase, focus: [...focus].join(' '), topic: [...topic].join(' ') };
    });
  const mentions = (entry, concept) => entry.phrase.includes(` ${concept} `);
  const forSubject = concept => entries.filter(entry => entry.focus === concept || mentions(entry, concept));
  const left = forSubject(first);
  const right = forSubject(second);
  const matchesBoth = left.filter(entry => right.includes(entry));
  const authority = entry => (entry.focus === first || entry.focus === second ? 4 : 0)
    + (entry.topic === first || entry.topic === second ? 5 : 0) + (entry.passage.kind === 'definition' ? 2 : 0);
  const compare = (a, b) => authority(b) - authority(a) || a.passage.text.length - b.passage.text.length;

  if (matchesBoth.length) {
    const [best, ...others] = matchesBoth.sort(compare);
    const bestPage = best.passage.href.split('#')[0];
    const additional = others.find(entry => authority(entry) >= 4 && entry.passage.href.split('#')[0] !== bestPage);
    return additional ? [best.passage, additional.passage] : [best.passage];
  }
  // A bridge must be named in the text on both sides. A shared page title is insufficient.
  for (const [key, label] of [...subjectIndex(passages)].sort(([a], [b]) => b.length - a.length)) {
    if ([first, second].some(subject => ` ${subject} `.includes(` ${key} `) || ` ${key} `.includes(` ${subject} `))) continue;
    const find = (options, subject) => options.filter(entry => entry.focus === subject && mentions(entry, key)).sort(compare)[0];
    const source = find(left, first);
    const target = find(right, second);
    if (source && target) return [{ ...source.passage, bridge: label }, target.passage];
  }
  return [];
}

export function selectGroundedAnswers(question, passages, candidates = candidatePassages(question, passages)) {
  const direct = selectDirectExcerpt(question, candidates) ?? findFunctionalExcerpt(question, passages);
  if (direct) return [direct];
  const definitions = selectDefinitionComparison(question, passages);
  return definitions.length ? definitions : findConceptConnection(question, passages);
}

export function coversRelationship(question, answers, passages) {
  const role = readFunctionalQuestion(question);
  if (role && !answers.some(answer => {
    const { phrase } = termsFor(answer);
    return phrase.includes(` ${role.target} `) && phrase.includes(` ${role.action} `);
  })) return false;
  const query = readQuestion(question);
  if (!query.words.has('lienhe')) return true;
  const requested = [...query.words].filter(word => !general.has(word));
  const entries = answers.map(termsFor);
  return requested.every(word => entries.some(({ body, focus }) => body.has(word) || focus.has(word)))
    && namedSubjects(question, passages).every(([name]) => entries.some(({ phrase, focus }) =>
      phrase.includes(` ${name} `) || [...focus].join(' ') === name));
}

export function collectAnswerContext(question, answers, passages) {
  const query = readQuestion(question);
  if (!answers.length || query.year || query.quantity || query.location || query.comparison) return [];

  const seen = new Set(answers.flatMap(answer => answer.text.split('\n')));
  const details = [];

  function addDetail(passage) {
    const lines = passage.text.split('\n').filter(line => line && !seen.has(line) && !exampleStart.test(line))
      .slice(0, query.detailed ? 4 : 2);
    if (!lines.length) return;
    for (const line of lines) seen.add(line);
    details.push({ ...passage, text: lines.join('\n') });
  }

  for (const answer of answers) {
    if (answer.kind === 'example') continue;
    if (answer.parentList) addDetail(answer.parentList);
    const contextHref = answer.contextHref ?? answer.parentList?.contextHref;
    if (contextHref) {
      const context = passages.find(passage => passage.href === contextHref && passage.kind === 'excerpt');
      if (context) addDetail(context);
    }
  }
  const primary = answers[0];
  if (answers.length === 1 && query.definition && primary.kind === 'definition' && primary.heading === 'Giới thiệu') {
    const subject = tokenList(primary.focus).join(' ');
    const context = passages.find(passage => passage.title === primary.title && passage.href !== primary.href
      && ['excerpt', 'list'].includes(passage.kind) && termsFor(passage).phrase.includes(` ${subject} `));
    if (context) addDetail(context);
  }
  if (query.words.has('lienhe')) {
    for (const answer of answers) {
      for (const href of answer.relatedHrefs ?? []) {
        const target = passages.find(passage => passage.href === href && ['definition', 'excerpt'].includes(passage.kind));
        if (target && !answers.some(passage => passage.href === target.href)) addDetail(target);
      }
    }
  }
  if (query.detailed && !query.why && !query.negated && (query.definition || query.words.has('lienhe'))
    && !isExperimentalRequest(normalizeSearchText(question))) {
    const names = namedSubjects(question, passages).map(([key]) => key);
    const titles = new Set(answers.map(answer => answer.title));
    const visited = new Set([...answers, ...details].map(passage => passage.href));
    for (const passage of passages) {
      if (details.length >= 3) break;
      if (!titles.has(passage.title) || visited.has(passage.href) || !['excerpt', 'definition', 'list'].includes(passage.kind)) continue;
      const { phrase, topic } = termsFor(passage);
      const sameConcept = names.some(name => [...topic].join(' ') === name || phrase.includes(` ${name} `));
      if (sameConcept) {
        addDetail(passage);
        visited.add(passage.href);
      }
    }
  }
  return details.slice(0, 3);
}

export function findRelatedSections(question, passages) {
  if (isExperimentalRequest(normalizeSearchText(question))) return [];
  const terms = [...readQuestion(question).words].filter(word => !general.has(word));
  if (!terms.length) return [];
  const entries = passages.map(passage => ({ passage, ...termsFor(passage) }));
  const vocabulary = new Set(entries.flatMap(({ body, focus, topic, heading }) => [...body, ...focus, ...topic, ...heading]));
  const alternatives = terms.map(term => {
    if (vocabulary.has(term) || term.length < 5) return [term];
    return [...vocabulary].filter(word => word.startsWith(term) || matchesTypo(term, word));
  });
  const lessonNames = new Set(entries.filter(({ topic }) => topic.size === 1).flatMap(({ topic }) => [...topic]));
  const subjectWords = alternatives.flat().filter(word => lessonNames.has(word));
  const has = (words, options) => options.some(word => words.has(word));
  const results = entries.map(({ passage, body, focus, topic, heading }) => {
    const named = subjectWords.length && [body, focus, topic, heading].some(words => has(words, subjectWords));
    if (subjectWords.length && !named) return { passage, score: 0 };
    let coverage = 0;
    let score = 0;
    for (const [index, options] of alternatives.entries()) {
      const local = has(body, options) || has(focus, options);
      const inHeading = has(heading, options);
      const inTitle = has(topic, options);
      if (!local && !inHeading && !inTitle) continue;
      const weight = options[0] === terms[index] ? 1 : 0.6;
      coverage += weight;
      const namesSubject = (topic.size === 1 && inTitle) || (focus.size === 1 && has(focus, options));
      score += weight * ((local ? 4 : 0) + (inHeading ? 2 : 0) + (namesSubject ? 16 : 0));
    }
    const relevant = named || coverage >= (terms.length === 1 ? 0.6 : 1.6);
    return { passage, score: relevant ? coverage * 8 + score : 0 };
  }).filter(result => result.score > 0).sort((a, b) => b.score - a.score);
  const seen = new Set();
  return results.filter(({ passage, score }) => score >= results[0].score * 0.6
    && !seen.has(passage.sectionHref) && seen.add(passage.sectionHref))
    .slice(0, 3).map(({ passage }) => passage);
}
