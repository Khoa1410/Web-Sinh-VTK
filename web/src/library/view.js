import { articlePath } from './content.js';

function createElement(tag, className = '', text = '') {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

export function renderTopicLinks(container, articles) {
  const links = articles.map(article => {
    const item = document.createElement('li');
    const link = createElement('a', '', article.title);
    link.href = articlePath(article.slug);
    item.append(link);
    return item;
  });
  container.replaceChildren(...links);
}

export function renderTopics(container, articles) {
  const rows = articles.map(article => {
    const row = createElement('article', 'topic-row');
    const copy = createElement('div', 'topic-copy');
    const path = articlePath(article.slug);
    const heading = createElement('h3', 'topic-title');
    const titleLink = createElement('a', '', article.title);
    titleLink.href = path;
    heading.append(titleLink);
    const link = createElement('a', 'topic-link', 'Xem thêm');
    link.href = path;
    link.setAttribute('aria-label', `Xem thêm về ${article.title}`);
    copy.append(
      heading,
      createElement('p', 'topic-description', article.topicSummary ?? article.summary),
      link,
    );

    const media = createElement('div', 'topic-media');
    if (article.image) {
      const image = document.createElement('img');
      image.src = article.image.src;
      image.alt = article.image.alt;
      image.loading = 'lazy';
      media.append(image);
    } else {
      media.setAttribute('aria-hidden', 'true');
    }

    row.append(copy, media);
    return row;
  });
  container.replaceChildren(...rows);
}

export function renderArticles(container, articles) {
  const cards = articles.map(article => {
    const card = createElement('article', 'article-card');
    const heading = createElement('h3');
    const sourceLink = createElement('a', '', article.title);
    sourceLink.href = article.source.url;
    sourceLink.hreflang = 'vi';
    heading.append(sourceLink);
    card.append(
      heading,
      createElement('p', '', article.summary),
      createElement('p', 'article-source', `${article.source.name} · Tiếng Việt`),
    );
    return card;
  });

  container.replaceChildren(...cards);
}
