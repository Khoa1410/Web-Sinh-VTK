// Treat Vietnamese with and without tone marks as the same search text.
export function normalizeSearchText(text) {
  return text.toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function tokenize(text) {
  return Array.from(text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu), match => {
    const normal = normalizeSearchText(match[0]);
    return {
      word: normal === 'adn' ? 'dna' : normal === 'arn' ? 'rna' : normal,
      start: match.index,
      end: match.index + match[0].length,
    };
  });
}

export function matchesTypo(term, word) {
  if (term.length < 3 || Math.abs(term.length - word.length) > 1) return false;

  const shorter = term.length <= word.length ? term : word;
  const longer = term.length <= word.length ? word : term;
  let firstDifference = 0;
  while (firstDifference < shorter.length && shorter[firstDifference] === longer[firstDifference]) {
    firstDifference++;
  }

  if (shorter.length === longer.length) {
    // A transposition is also useful for short acronyms such as DNA.
    if (firstDifference + 1 < shorter.length
        && shorter[firstDifference] === longer[firstDifference + 1]
        && shorter[firstDifference + 1] === longer[firstDifference]
        && shorter.slice(firstDifference + 2) === longer.slice(firstDifference + 2)) return true;
    return term.length >= 4 && shorter.slice(firstDifference + 1) === longer.slice(firstDifference + 1);
  }
  return term.length >= 4 && shorter.slice(firstDifference) === longer.slice(firstDifference + 1);
}

const groupOrder = { title: 0, topic: 1, knowledge: 2, other: 3 };

function pageGroup(path = '') {
  if (/(?:^|\/)bai-viet\//u.test(path)) return 'topic';
  if (/(?:^|\/)kien-thuc\/(?!index\.html$)[^/]+\.html$/u.test(path)) return 'knowledge';
  return 'other';
}

function phraseScore(tokens, phrase, offset = 0) {
  let score = 0;
  for (let i = 0; i < phrase.length; i++) {
    const match = phrase[i].get(tokens[offset + i]?.word);
    if (!match) return 0;
    score += match;
  }
  return score;
}

function definitionTerm(query) {
  const normalized = normalizeSearchText(query);
  return /^(.+?) (?:co nghia la gi|la gi|la the nao)(?: (?:vay|the|a))?$/u.exec(normalized)?.[1]
    ?? /^(?:the nao la|dinh nghia(?: ve)?|khai niem(?: ve)?) (.+)$/u.exec(normalized)?.[1];
}

export function createSiteSearch(pages) {
  const vocabulary = new Set();
  const indexedPages = pages.map(({ path, title, blocks }) => ({
    path, title, group: pageGroup(path), titleTokens: tokenize(title ?? ''),
    blocks: blocks.map(({ text, label, owner }, block) => {
      const tokens = tokenize(text);
      for (const { word } of tokens) vocabulary.add(word);
      const definition = Boolean(owner?.closest('.article-intro,[data-definition]'));
      return { label, text, block, tokens, definition };
    }),
  }));

  function findPhrase(query, preferDefinitions = false) {
    const terms = tokenize(query);
    if (!terms.length) return [];

    const alternatives = new Map();
    for (const { word: term } of terms) {
      if (alternatives.has(term)) continue;
      const matches = new Map();
      if (vocabulary.has(term)) {
        matches.set(term, 3);
      } else {
        for (const word of vocabulary) {
          if (word.startsWith(term)) matches.set(word, 2);
          else if (matchesTypo(term, word)) matches.set(word, 1);
        }
      }
      if (!matches.size) return [];
      alternatives.set(term, matches);
    }

    const phrase = terms.map(({ word }) => alternatives.get(word));
    const results = [];
    for (const { path, title, group, titleTokens, blocks } of indexedPages) {
      const titleScore = titleTokens.length === phrase.length ? phraseScore(titleTokens, phrase) : 0;
      const containsTitleTerm = group === 'knowledge' && titleTokens.some((_, offset) => phraseScore(titleTokens, phrase, offset));
      const resultGroup = titleScore || containsTitleTerm ? 'title' : group;
      for (const { tokens, definition, ...location } of blocks) {
        for (let offset = 0; offset <= tokens.length - phrase.length; offset++) {
          const score = phraseScore(tokens, phrase, offset);
          if (!score) continue;
          results.push({
            ...location, path, title, group: resultGroup, titleScore,
            start: tokens[offset].start,
            end: tokens[offset + phrase.length - 1].end,
            score: score + (preferDefinitions && definition && resultGroup === 'title' ? 1 : 0),
          });
        }
      }
    }

    return results.sort((left, right) => groupOrder[left.group] - groupOrder[right.group]
      || right.titleScore - left.titleScore || right.score - left.score);
  }

  return function search(query = '') {
    const direct = findPhrase(query);
    if (direct.length) return direct;
    const subject = definitionTerm(query);
    return subject ? findPhrase(subject, true) : direct;
  };
}

export function createPassageLookup(pages) {
  const byPath = new Map(pages.map(page => [page.path, page]));
  const compact = text => text.replace(/\s+/gu, ' ').trim();

  return function passageLocation({ href, sourceElement, value, text }) {
    const path = href.split('#')[0];
    const page = byPath.get(path);
    if (!page || !sourceElement) return null;
    const target = compact(value ?? text);
    if (!target) return null;
    const matches = page.blocks.flatMap(({ owner, text, label }, block) => {
      if (!sourceElement.contains(owner)) return [];
      const excerpt = compact(text);
      if (!excerpt || (!target.includes(excerpt) && !excerpt.includes(target))) return [];
      const start = text.search(/\S/u);
      return [{ path, title: page.title, group: pageGroup(path), block, label, text,
        start, end: text.trimEnd().length, exact: excerpt === target }];
    });
    return matches.find(match => match.exact) ?? matches.sort((a, b) => b.text.length - a.text.length)[0] ?? null;
  };
}

const searchStopWords = new Set(('ai ay ban bang bao bi biet cac cai can cau cho co cua cung da dang de den dieu duoc gi ' +
  'giua hay hoi khi khong la lam lai lay ma minh mot nao nay no nhu nhung o ra rang roi sao se su tai the thi tim toi trong tu va vay ve voi xin').split(' '));

function searchWords(text) {
  const words = tokenize(text).map(({ word }) => word.length > 1 && !searchStopWords.has(word) ? word : '');
  const terms = new Set(words.filter(Boolean));
  for (const [index, word] of words.entries()) {
    const next = words[index + 1];
    if (word && next) terms.add(`${word} ${next}`);
  }
  return terms;
}

export function createRelatedSearch(pages) {
  const frequency = new Map();
  const excerpts = pages.flatMap(({ path, title, blocks }) => {
    const group = pageGroup(path);
    const body = blocks.flatMap(({ owner, text, label }, block) => {
      if (!owner.matches('p,li,th,td,dd,blockquote,figcaption') || !owner.closest('main')
          || owner.closest('nav,.article-sources,.related-topics,#tim-kiem')) return [];
      const excerpt = text.trim();
      if (excerpt.length < 25) return [];
      const start = text.indexOf(excerpt);
      const headingWords = searchWords(`${title} ${label}`);
      return [{ text: excerpt, title, heading: label || 'Nội dung', words: searchWords(excerpt),
        headingWords,
        result: { path, title, group, block, label, text, start, end: start + excerpt.length } }];
    });
    for (const word of new Set(body.flatMap(({ words, headingWords }) => [...words, ...headingWords]))) {
      frequency.set(word, (frequency.get(word) ?? 0) + 1);
    }
    return body;
  });

  return function related(query, limit) {
    const words = searchWords(query);
    if (!words.size) return [];
    const keywords = [...words].filter(word => !word.includes(' '));
    const years = keywords.filter(word => /^\d{4}$/u.test(word));
    const terms = [...words].filter(word => frequency.has(word)).map(word => [
      word, 1 + Math.log((pages.length + 1) / (1 + frequency.get(word))),
    ]);
    const ranked = excerpts.map(candidate => {
      const overlap = keywords.filter(word => candidate.words.has(word)).length;
      const grounded = overlap >= Math.max(2, Math.ceil(keywords.length / 2))
        && years.every(year => candidate.words.has(year));
      const score = terms.reduce((score, [word, weight]) => score + weight * (
        Number(candidate.words.has(word)) + 0.4 * Number(candidate.headingWords.has(word))
      ), 0);
      return { candidate, grounded, score };
    }).sort((left, right) => Number(right.grounded) - Number(left.grounded) || right.score - left.score
      || groupOrder[left.candidate.result.group] - groupOrder[right.candidate.result.group]);
    const counts = new Map();
    const seen = new Set();
    const choices = [];
    for (const { candidate, grounded, score } of ranked) {
      const { result: { path }, text } = candidate;
      const count = counts.get(path) ?? 0;
      if (seen.has(text) || count >= (score > 0 ? 2 : 1)) continue;
      counts.set(path, count + 1);
      seen.add(text);
      choices.push({ ...candidate, grounded });
      if (choices.length >= limit) break;
    }
    return choices;
  };
}
