import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

const source = new URL('../web/', import.meta.url);
const scriptUrl = new URL('./src/reading-settings.js', source);
const script = await readFile(scriptUrl, 'utf8');
const storageKey = 'sinh-vtk-reading-settings';

async function openPage(path, preference) {
  const html = await readFile(new URL(path, source), 'utf8');
  const page = new JSDOM(html, { runScripts: 'outside-only', url: `https://example.test/Web-Sinh-VTK/${path}` });
  if (preference != null) page.window.localStorage.setItem(storageKey, preference);
  page.window.eval(script);
  const { document } = page.window;
  if (document.readyState === 'loading') {
    await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
  }
  return page;
}

test('loads the same reading settings from every page header', async () => {
  const paths = (await readdir(source, { recursive: true })).filter(path => path.endsWith('.html'));
  for (const path of paths) {
    const page = await openPage(path);
    try {
      const { document } = page.window;
      const entry = document.querySelector('head script[src$="reading-settings.js"]');
      assert(entry, path);
      assert.equal(new URL(entry.getAttribute('src'), new URL(path, source)).href, scriptUrl.href, path);
      assert(document.querySelector('.site-header .reading-settings > summary'), path);
    } finally {
      page.window.close();
    }
  }
});

test('applies settings immediately and restores them when navigating from home to an article', async (t) => {
  const home = await openPage('index.html');
  t.after(() => home.window.close());
  const { document, Event } = home.window;
  const menu = document.querySelector('.reading-settings');
  const toggle = menu.querySelector('summary');
  toggle.click();
  assert.equal(menu.open, true);

  function change(name, value) {
    const control = menu.querySelector(`[name="${name}"]`);
    control.value = value;
    control.dispatchEvent(new Event(control.type === 'range' ? 'input' : 'change', { bubbles: true }));
    return control;
  }
  change('theme', 'dark');
  change('font', 'serif');
  change('warmth', '75');
  const size = change('size', '130');
  const spacing = change('spacing', '1.9');
  const root = document.documentElement;
  assert.equal(root.dataset.readingTheme, 'dark');
  assert.equal(root.dataset.readingFont, 'serif');
  assert.equal(root.style.getPropertyValue('--reading-warmth'), '75%');
  assert.equal(root.style.getPropertyValue('--reading-scale'), '1.3');
  assert.equal(root.style.getPropertyValue('--reading-spacing'), '1.9');
  assert.equal(spacing.getAttribute('aria-valuetext'), '1,9×');

  size.dispatchEvent(new home.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(menu.open, false);
  assert.equal(document.activeElement, toggle);

  const saved = home.window.localStorage.getItem(storageKey);
  const article = await openPage('bai-viet/phien-ma-nguoc.html', saved);
  t.after(() => article.window.close());
  const articleDocument = article.window.document;
  assert.equal(articleDocument.documentElement.dataset.readingTheme, 'dark');
  assert.equal(articleDocument.getElementById('reading-font').value, 'serif');
  assert.equal(articleDocument.getElementById('reading-spacing').value, '1.9');
  assert.equal(articleDocument.getElementById('reading-warmth').value, '75');
  assert.equal(articleDocument.querySelector('.reading-settings').parentElement.className, 'article-nav');

  articleDocument.querySelector('.reading-settings-reset').click();
  assert.equal(articleDocument.documentElement.dataset.readingTheme, 'light');
  assert.equal(articleDocument.documentElement.dataset.readingFont, 'default');
  assert.equal(articleDocument.getElementById('reading-size').value, '100');
  assert.equal(articleDocument.getElementById('reading-spacing').value, '1.6');
  assert.equal(articleDocument.getElementById('reading-warmth').value, '0');
});
