import { articlePath, articles } from './library/content.js';
import { linkKnowledgeTerms } from './library/knowledge-links.js';
import { initSiteSearch } from './library/search-ui.js';
import { renderArticles, renderTopicLinks, renderTopics } from './library/view.js';
import { initSupportChat } from './support/chat.js';

const searchInput = document.getElementById('search-query');
renderTopics(document.getElementById('topic-list'), articles);
renderArticles(document.getElementById('article-list'), articles);
linkKnowledgeTerms(document.getElementById('noi-dung'));
const articlePages = articles.map(({ slug, title }) => ({ path: articlePath(slug), title }));
const knowledgePages = [
  ['index', 'Kiến thức'], ['rna', 'RNA'], ['dna', 'DNA'], ['enzyme', 'Enzyme'],
  ['protein', 'Protein'], ['nucleotide', 'Nucleotide'],
  ['nhiem-sac-the', 'Nhiễm sắc thể'],
  ['intron-exon', 'Intron và exon'], ['telomerase', 'Telomerase'], ['retrovirus', 'Retrovirus'],
].map(([slug, title]) => ({ path: `./kien-thuc/${slug}.html`, title }));
const aboutPages = Array.from(document.querySelectorAll('#gioi-thieu a[data-search-page]'), link => ({
  path: link.getAttribute('href'),
  title: link.textContent.trim(),
}));
initSiteSearch([...articlePages, ...knowledgePages, ...aboutPages]);

for (const menu of document.querySelectorAll('.topic-menu')) {
  renderTopicLinks(menu.querySelector('ul'), articles);
}

const navigationMenus = document.querySelectorAll('.mobile-nav, .topic-menu');
for (const menu of navigationMenus) {
  menu.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !menu.open) return;
    event.stopPropagation();
    menu.open = false;
    menu.querySelector('summary').focus();
  });
}

document.addEventListener('click', event => {
  const link = event.target.closest('a');
  for (const menu of navigationMenus) {
    if (link || !menu.contains(event.target)) menu.open = false;
  }
});

document.querySelector('[data-focus-search]').addEventListener('click', event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (location.hash !== '#tim-kiem') history.pushState(null, '', '#tim-kiem');
  document.getElementById('tim-kiem').scrollIntoView();
  searchInput.focus({ preventScroll: true });
});

function redirectOldArticleLink() {
  const oldPrefix = '#bai/';
  if (!location.hash.startsWith(oldPrefix)) return;

  const slug = location.hash.slice(oldPrefix.length);
  if (articles.some(article => article.slug === slug)) location.replace(articlePath(slug));
}

window.addEventListener('hashchange', redirectOldArticleLink);
redirectOldArticleLink();
initSupportChat();
