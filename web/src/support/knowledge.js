import { articles, articlePath } from '../library/content.js';
import { normalizeSearchText } from '../library/search.js';

const clean = text => text.replace(/\s+/gu, ' ').trim();
const headingText = node => clean(node.textContent).replace(/^(?:\d+|[a-z])[.)]\s+/iu, '');
const exampleStart = /^ví dụ(?=[:\s]|$)/iu;

// Read article HTML so edits to a lesson and its anchors are reflected in chat.
export function extractPassages(document, article) {
  const passages = [];
  for (const section of document.querySelectorAll('article > section:not(.article-sources):not(.related-topics)')) {
    const h2 = section.querySelector('h2[id]');
    if (!h2) continue;
    const sectionName = headingText(h2);
    let heading = sectionName;
    let anchor = h2.id;

    function add(text, focus = heading, kind = 'excerpt', element, subjects) {
      if (!text) return;
      const path = articlePath(article.slug);
      const passage = {
        title: article.title, heading, href: path + '#' + (element?.id || anchor), text, focus, sectionName, kind, subjects,
        sectionHref: path + '#' + h2.id,
      };
      if (element?.dataset.answerContext) passage.contextHref = path + element.dataset.answerContext;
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
          const passage = add(text, heading, 'excerpt', element);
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

export async function loadPassages() {
  const documents = await Promise.all(articles.map(async article => {
    const response = await fetch(articlePath(article.slug));
    if (!response.ok) throw new Error('Không đọc được bài ' + article.title);
    const parsed = new DOMParser().parseFromString(await response.text(), 'text/html');
    const passages = extractPassages(parsed, article);
    if (!passages.length) throw new Error('Bài viết chưa có đoạn để trích dẫn.');
    return passages;
  }));
  return documents.flat();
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
  [/\b(moi lien he|lien quan|lien he|ket hop)\b/g, 'lienhe'],
  [/\b(tong hop|chuyen doi|chuyen|tao ra|tao)\b/g, 'tao'],
  [/\b(nguon goc tu|bat nguon tu|xuat phat tu)\b/g, 'tu'],
  [/\b(cong nghe|phuong phap|su dung|nghien cuu|vi du|ung thu)\b/g, group => group.replace(' ', '')],
];

function canonical(text) {
  return equivalents.reduce((value, [pattern, replacement]) => value.replace(pattern, replacement), normalizeSearchText(text));
}

const stop = new Set(('a an b ban bang bay ben bi biet cac can cach cai cau chung co congnghe cua cung ' +
  'da dang day de den dieu do doi duoc giai gi giua giup hay hoac hoi khi khong la lai lam lieu ma minh mot nao nen neu nhu ' +
  'nhung o phai qua qua rang ra rat sao se su tai theo the thi thich tin toi trong tren tung tu va ve voi').split(' '));
const general = new Set(['hanche', 'khainiem', 'lienhe', 'nghiencuu', 'phuongphap', 'sosanh', 'sudung', 'thanhphan', 'ungdung', 'vaitro', 'vidu']);
const labDetails = /\b(?:giao thuc|protocol|nhiet do|nong do|lieu luong|quy trinh chi tiet|huong dan thi nghiem)\b/;
const negativeStatement = /\b(?:khong|chua) (?:duoc )?(?:dung|tao|co|can|chua)\b/;

const meaningfulWords = text => text.split(' ').filter(word => word && !stop.has(word));
const tokenList = text => meaningfulWords(canonical(text));
const tokens = text => new Set(tokenList(text));

function readQuestion(question) {
  const normalized = normalizeSearchText(question);
  const requests = /\b(?:bai viet noi gi ve|cho toi biet|cho minh biet|cho biet|giai thich|giup minh|giup toi|thuat ngu|nghia la gi|la cai gi|la gi|nhu the nao|the nao|ra sao|o diem nao|diem gi|cho nao|tai sao|vi sao|ly do|nguyen nhan|nam nao|khi nao|bao gio|bao nhieu|co phai|hai congnghe|o dau|dia diem nao|loai nao|gi vay|xay ra|dien ra)\b/g;
  const phrased = normalized
    .replace(/\bqua trinh (?=phien ma\b)/g, '')
    .replace(/\b(?:dung de lam gi|de lam gi)\b/g, 'ung dung')
    .replace(/\b(?:giup (?:gi|ich gi)|co ich gi|loi ich)\b/g, 'vai tro')
    .replace(/\b(?:quan trong|can thiet)(?= trong\b)/g, 'vai tro')
    .replace(/\b(?:chat gi xuc tac(?: cho)?|enzyme? (?:gi|nao) xuc tac(?: cho)?)\b/g, 'enzyme')
    .replace(/\bxuc tac (?:boi|nho) (?:enzyme?(?: gi| nao)?|chat (?:gi|nao))\b/g, 'enzyme')
    .replace(/\b(?:cho|lay|neu)(?= vi du\b)/g, '')
    .replace(/\b(?:dung|lay) (?:(?:cai )?gi )?(?:lam )?khuon\b/g, 'khuon');
  const words = new Set(meaningfulWords(canonical(phrased).replace(requests, ' ').trim().replace(/(?:^| )vay$/, '')));
  return {
    words,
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
  if (labDetails.test(normalized)) return null;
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

function namedSubjects(question, passages) {
  let names = subjectIndexes.get(passages);
  if (!names) {
    names = new Map();
    for (const passage of passages) {
      const labels = passage.subjects ?? (passage.kind === 'definition' || passage.kind === 'row'
        ? passage.focus.split(/\s+và\s+/iu) : canonical(passage.focus) === 'khainiem' ? [passage.title] : []);
      for (const label of labels) {
        const key = tokenList(label).join(' ');
        if (key && !names.has(key)) names.set(key, label);
      }
    }
    subjectIndexes.set(passages, names);
  }
  const text = ` ${tokenList(question).join(' ')} `;
  const matches = [...names].filter(([key]) => text.includes(` ${key} `));
  return matches.filter(([key]) => !matches.some(([other]) => other !== key && ` ${other} `.includes(` ${key} `)));
}

export function supportContext(question, answers, passages) {
  if (!answers.length) return null;
  const subjects = namedSubjects(question, passages).map(([, label]) => label);
  const comparison = answers.length === 1 && answers[0].subjects ? answers[0] : null;
  const { words } = readQuestion(question);
  const facets = [...words].filter(word => tableCriteria.has(word));
  return { subjects, comparison, facet: facets.length === 1 ? facets[0] : undefined };
}

const topicFollowUps = new Set(['ungdung', 'vaitro', 'hanche', 'thanhphan', 'khainiem', 'vidu']);
const facetLabels = { enzyme: 'enzyme', khuon: 'khuôn', sanpham: 'sản phẩm', chieuchuyendoi: 'chiều chuyển đổi' };

export function resolveSupportFollowUp(question, previous, passages) {
  if (!previous) return question;
  const comparison = expandComparisonFollowUp(question, previous.comparison);
  if (comparison !== question) return comparison;

  const normalized = normalizeSearchText(question);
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
  if (aspect !== rest && ((named && intent.comparison) || /\b(?:o|trong) (?:nhung |cac )?(?:muc|phan|bai)(?: viet| hoc)? nao$/.test(aspect))) {
    return `${previous.subjects[0]} ${aspect}`;
  }
  if (!named && intent.words.size && [...intent.words].every(word => tableCriteria.has(word) || topicFollowUps.has(word))) {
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
    text, body,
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

function evidenceScore(query, passage, allowPartial = false) {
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

export function candidatePassages(question, passages, { allowPartial = false } = {}) {
  const normalized = normalizeSearchText(question);
  if (labDetails.test(normalized)) return [];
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
  for (const { passage } of ranked) {
    const text = termsFor(passage).text;
    if (!candidates.has(text)) candidates.set(text, passage);
    if (candidates.size === 6) break;
  }
  return [...candidates.values()];
}

export function selectDirectExcerpt(question, candidates) {
  const query = readQuestion(question);
  if (query.comparison) return candidates.find(passage => matchesComparison(query, passage)) ?? null;
  const relationship = candidates.find(passage => matchesRelationship(query, passage));
  if (relationship) return relationship;
  for (const passage of candidates) {
    const column = tableColumn(query, passage);
    if (column === -1) continue;
    const subject = passage.subjects[column];
    return { ...passage, subjects: undefined, kind: 'fact', text: `${subject} · ${passage.focus} — ${passage.cells[column]}` };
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
  return first && !query.comparison && evidenceScore(query, first) >= 4 ? first : null;
}

export function collectAnswerContext(question, answers, passages) {
  const query = readQuestion(question);
  if (query.year || query.quantity || query.location || query.comparison) return [];

  const seen = new Set(answers.flatMap(answer => answer.text.split('\n')));
  const details = [];

  function addDetail(passage) {
    const lines = passage.text.split('\n').filter(line => line && !seen.has(line) && !exampleStart.test(line)).slice(0, 2);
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
  return details;
}

export function selectRelatedSection(question, passages) {
  if (labDetails.test(normalizeSearchText(question))) return null;
  const terms = [...readQuestion(question).words].filter(word => !general.has(word));
  let closest = null;
  let bestScore = 0;
  for (const passage of passages) {
    const headings = tokens(`${passage.title} ${passage.heading} ${passage.sectionName}`);
    const body = tokens(passage.text);
    const headingMatches = terms.filter(word => headings.has(word)).length;
    const bodyMatches = terms.filter(word => body.has(word)).length;
    if (headingMatches === 0 && bodyMatches < 2) continue;
    const score = headingMatches * 2 + bodyMatches;
    if (score > bestScore) {
      bestScore = score;
      closest = passage;
    }
  }
  return closest;
}
