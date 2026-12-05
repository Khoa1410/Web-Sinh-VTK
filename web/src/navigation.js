const hoverDelay = 80;

function pageRoute(value, site) {
  if (!value) return null;
  let url;
  try {
    url = new URL(value, site);
  } catch {
    return null;
  }
  if (url.origin !== site.origin || !url.pathname.startsWith(site.pathname)) return null;
  const path = url.pathname.slice(site.pathname.length).replace(/(?:^|\/)index\.html$/u, '').replace(/\/$/u, '');
  if (!path) return { path, depth: 0 };
  // The topic and about sections are anchors on the homepage. The knowledge catalogue is its own page.
  const depth = path.split('/').length - (/^(?:bai-viet|gioi-thieu)\//u.test(path) ? 1 : 0);
  return { path, depth };
}

export function pageDirection(from, to, site, historyStep = 0) {
  const previous = pageRoute(from, site);
  const next = pageRoute(to, site);
  if (!previous || !next || previous.path === next.path) return null;
  return (next.depth - previous.depth || historyStep) < 0 ? 'back' : 'forward';
}

function initPageMotion(document, view, site) {
  const root = document.documentElement;
  const native = 'CSSViewTransitionRule' in view;
  const storageKey = `sinh-vtk-last-page:${site.pathname}`;
  const activityPrefix = `${storageKey}:active:`;
  const maxActivityAge = 24 * 60 * 60 * 1000;
  const stepKey = 'sinhVtkPageStep';
  const timingType = () => view.performance.getEntriesByType?.('navigation')[0]?.type;
  const current = new URL(document.URL);
  current.search = '';
  current.hash = '';

  function activityKey() {
    try {
      const tabKey = `${storageKey}:tab`;
      let tab = view.sessionStorage.getItem(tabKey);
      if (!tab) {
        tab = view.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
        view.sessionStorage.setItem(tabKey, tab);
        for (const key of Object.keys(view.localStorage)) {
          if (!key.startsWith(activityPrefix)) continue;
          const record = JSON.parse(view.localStorage.getItem(key));
          if (!record?.time || Date.now() - record.time > maxActivityAge) view.localStorage.removeItem(key);
        }
      }
      return activityPrefix + tab;
    } catch {
      return null;
    }
  }

  const activeKey = native && view.navigation?.activation ? null : activityKey();

  function lastPage(restoring = false) {
    try {
      const saved = JSON.parse(view.sessionStorage.getItem(storageKey));
      if (!restoring || !activeKey || (saved?.url && saved.url !== current.href)) return saved;
      // A restored document can initially see its old sessionStorage snapshot in Firefox.
      const active = JSON.parse(view.localStorage.getItem(activeKey));
      return active && Date.now() - active.time <= maxActivityAge ? active : saved;
    } catch {
      return null;
    }
  }

  let step;
  if (!view.navigation?.activation) {
    const savedStep = view.history.state?.[stepKey];
    const lastStep = lastPage()?.step;
    step = Number.isSafeInteger(savedStep) ? savedStep : (Number.isSafeInteger(lastStep) ? lastStep : 0) + 1;
    if (step !== savedStep) {
      try {
        view.history.replaceState({ ...view.history.state, [stepKey]: step }, '');
      } catch {
        // The route hierarchy still determines the direction when the entry cannot be updated.
      }
    }
  }

  function direction(activation, recorded) {
    if (activation?.navigationType === 'reload') return null;
    const previous = recorded?.url === current.href ? null : recorded;
    const from = activation?.from?.url ?? previous?.url ?? document.referrer;
    const to = activation?.entry?.url ?? document.URL;
    const index = currentStep();
    let historyStep = Number.isSafeInteger(index) && Number.isSafeInteger(previous?.step) ? index - previous.step : 0;
    if (activation?.navigationType === 'traverse' && activation.from?.index >= 0 && activation.entry?.index >= 0) {
      historyStep = activation.entry.index - activation.from.index;
    }
    return pageDirection(from, to, site, historyStep);
  }

  function currentStep() {
    const index = view.navigation?.currentEntry?.index ?? view.navigation?.activation?.entry?.index;
    return index >= 0 ? index : step;
  }

  function remember() {
    const record = JSON.stringify({ url: current.href, step: currentStep(), time: Date.now() });
    try {
      view.sessionStorage.setItem(storageKey, record);
      if (activeKey) view.localStorage.setItem(activeKey, record);
    } catch {
      // The current page can still use its referrer when storage is unavailable.
    }
  }

  function apply(value) {
    if (value) root.dataset.pageDirection = value;
    else delete root.dataset.pageDirection;
  }

  function traversalActivation(activation) {
    return activation?.navigationType === 'traverse' ? activation : null;
  }

  const initialActivation = view.navigation?.activation;
  const initialTiming = timingType();
  const fromHistory = initialTiming === 'back_forward';
  const previousAtOpen = lastPage(fromHistory);
  const initialDirection = fromHistory
    ? direction(traversalActivation(initialActivation), previousAtOpen) : direction(initialActivation);
  apply(initialTiming === 'reload' ? null : initialDirection);
  if (!native) root.classList.add('page-enter');
  remember();

  view.addEventListener('pagereveal', event => {
    if (!event.viewTransition) return;
    const activation = view.navigation?.activation;
    const recorded = lastPage(true);
    if (timingType() === 'back_forward' && recorded?.url !== current.href) {
      apply(direction(traversalActivation(activation), recorded));
    } else if (activation?.navigationType === 'traverse') {
      apply(direction(activation));
    }
  });
  view.addEventListener('pageshow', event => {
    if (event.persisted || (!fromHistory && timingType() === 'back_forward')) {
      const activation = view.navigation?.activation;
      const recorded = lastPage(true);
      const previous = !event.persisted && recorded?.url === current.href ? previousAtOpen : recorded;
      apply(direction(traversalActivation(activation), previous));
      if (!native && root.dataset.pageDirection && view.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) {
        // A back/forward restore reuses the document and its already-finished entry animation.
        root.classList.remove('page-enter');
        void root.offsetWidth;
        root.classList.add('page-enter');
      }
    }
    remember();
  });
  view.addEventListener('pagehide', remember);
}

export function initNavigation(document, site = new URL('../', import.meta.url)) {
  const view = document.defaultView;
  initPageMotion(document, view, site);

  const prefetched = new Set();
  let hoverTimer;

  function articleUrl(link) {
    if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return null;
    let url;
    try {
      url = new URL(link.href, document.baseURI);
    } catch {
      return null;
    }
    if (!/^https?:$/.test(url.protocol) || url.origin !== site.origin || !url.pathname.startsWith(site.pathname)) return null;
    if (!/^(?:bai-viet|kien-thuc)\/[^/]+\.html$/u.test(url.pathname.slice(site.pathname.length))) return null;
    url.hash = '';
    const current = new URL(document.URL);
    current.hash = '';
    return url.href === current.href ? null : url.href;
  }

  function prefetch(url) {
    const { connection, onLine } = view.navigator;
    if (onLine === false || connection?.saveData || connection?.type === 'cellular'
      || ['slow-2g', '2g', '3g'].includes(connection?.effectiveType)) return;
    if (prefetched.has(url)) return;
    prefetched.add(url);

    if (view.HTMLScriptElement.supports?.('speculationrules')) {
      const rules = document.createElement('script');
      rules.type = 'speculationrules';
      rules.textContent = JSON.stringify({ prefetch: [{ urls: [url] }] });
      document.head.append(rules);
    } else {
      const hint = document.createElement('link');
      hint.rel = 'prefetch';
      hint.href = url;
      document.head.append(hint);
    }
  }

  function crossedLink(event) {
    const link = event.target.closest?.('a[href]');
    if (!link || (event.relatedTarget instanceof view.Node && link.contains(event.relatedTarget))) return null;
    return link;
  }

  document.addEventListener('pointerover', event => {
    if (event.pointerType !== 'mouse' || event.buttons) return;
    const link = crossedLink(event);
    if (!link) return;
    view.clearTimeout(hoverTimer);
    const url = articleUrl(link);
    if (url && !prefetched.has(url)) hoverTimer = view.setTimeout(() => prefetch(url), hoverDelay);
  });
  document.addEventListener('pointerout', event => {
    if (event.pointerType === 'mouse' && crossedLink(event)) view.clearTimeout(hoverTimer);
  });
}

if (globalThis.document) initNavigation(document);
