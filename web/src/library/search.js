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

export function createSiteSearch(pages) {
  const vocabulary = new Set();
  const entries = pages.flatMap(page => page.blocks.map(({ text, label }, block) => {
    const tokens = tokenize(text);
    for (const { word } of tokens) vocabulary.add(word);
    return { path: page.path, title: page.title, label, text, block, tokens };
  }));

  return function search(query = '') {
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
    for (const { tokens, ...location } of entries) {
      for (let offset = 0; offset <= tokens.length - phrase.length; offset++) {
        let score = 0;
        let index = 0;
        for (; index < phrase.length; index++) {
          const match = phrase[index].get(tokens[offset + index].word);
          if (!match) break;
          score += match;
        }
        if (index !== phrase.length) continue;
        results.push({
          ...location,
          start: tokens[offset].start,
          end: tokens[offset + phrase.length - 1].end,
          score,
        });
      }
    }

    return results.sort((left, right) => right.score - left.score);
  };
}
