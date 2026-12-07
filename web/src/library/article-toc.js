import { normalizeSearchText } from './search.js';

export function initArticleToc(main) {
  if (main.matches('.knowledge-directory') || main.querySelector('.article-toc')) return;
  const document = main.ownerDocument;
  const view = document.defaultView;
  const content = main.querySelector(':scope > article') ?? main;
  const headings = [...content.querySelectorAll('h2,h3')]
    .filter(heading => heading.textContent.trim() && !heading.closest('nav,[hidden],[aria-hidden="true"]'));
  if (headings.length < 2) return;

  const ids = new Set([...document.querySelectorAll('[id]')].map(element => element.id));
  const nav = document.createElement('nav');
  const disclosure = document.createElement('details');
  const summary = document.createElement('summary');
  const currentLabel = document.createElement('span');
  const list = document.createElement('ul');
  nav.className = 'article-toc';
  nav.setAttribute('aria-label', 'Mục lục');
  currentLabel.className = 'article-toc-current';
  currentLabel.setAttribute('aria-hidden', 'true');
  summary.append('Mục lục', currentLabel);
  list.className = 'article-toc-list';
  disclosure.append(summary, list);
  nav.append(disclosure);

  let group;
  let sublist;
  const entries = headings.map(heading => {
    const title = heading.textContent.replace(/\s+/gu, ' ').trim();
    if (!heading.id) {
      const slug = normalizeSearchText(title.replace(/^(?:\d+|[a-z])[.)]\s+/iu, '')).replaceAll(' ', '-') || 'muc';
      let id = slug;
      for (let suffix = 2; ids.has(id); suffix++) id = `${slug}-${suffix}`;
      heading.id = id;
      ids.add(id);
    }
    if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = '#' + encodeURIComponent(heading.id);
    link.textContent = title;
    item.append(link);

    if (heading.tagName === 'H2') {
      group = item;
      sublist = undefined;
      list.append(item);
    } else if (group) {
      if (!sublist) {
        sublist = document.createElement('ul');
        group.append(sublist);
      }
      sublist.append(item);
    } else {
      list.append(item);
    }
    return { heading, link, title };
  });

  const firstSection = [...content.children].find(element => element.contains(headings[0]));
  firstSection.before(nav);
  main.dataset.hasToc = '';
  const header = document.querySelector('.site-header');
  let active;
  let frame;

  function updateActive() {
    frame = undefined;
    const top = Math.max(header?.getBoundingClientRect().bottom ?? 0, nav.getBoundingClientRect().bottom) + 24;
    let next;
    for (const entry of entries) {
      if (entry.heading.getBoundingClientRect().top > top) break;
      next = entry;
    }

    // A short last section can stay below the tracking line when the browser reaches the end.
    const viewport = document.documentElement.clientHeight;
    const atEnd = view.scrollY + viewport >= document.documentElement.scrollHeight - 1;
    if (atEnd && view.location.hash) {
      const destination = entries.find(({ link }) => link.hash === view.location.hash);
      const bounds = destination?.heading.getBoundingClientRect();
      if (bounds && bounds.top >= 0 && bounds.top < viewport) next = destination;
    }
    if (next === active) return;
    active?.link.removeAttribute('aria-current');
    active = next;
    active?.link.setAttribute('aria-current', 'location');
    currentLabel.textContent = active?.title ?? '';
  }

  function scheduleUpdate() {
    frame ??= view.requestAnimationFrame(updateActive);
  }

  function measure() {
    if (header) main.style.setProperty('--article-header-height', `${header.offsetHeight}px`);
    main.style.setProperty('--article-toc-height', `${nav.offsetHeight}px`);
    scheduleUpdate();
  }

  disclosure.addEventListener('click', event => {
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.target.closest('a')) {
      disclosure.open = false;
    }
  });
  disclosure.addEventListener('keydown', event => {
    if (event.key === 'Escape' && disclosure.open) {
      disclosure.open = false;
      summary.focus();
    }
  });
  document.addEventListener('click', event => {
    if (disclosure.open && !nav.contains(event.target)) disclosure.open = false;
  });
  view.addEventListener('scroll', scheduleUpdate, { passive: true });
  view.addEventListener('hashchange', scheduleUpdate);
  view.addEventListener('pageshow', measure);
  view.addEventListener('resize', measure);
  if (view.ResizeObserver) {
    const observer = new view.ResizeObserver(measure);
    if (header) observer.observe(header);
    observer.observe(nav);
  }
  measure();
}
