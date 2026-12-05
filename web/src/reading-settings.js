(() => {
  const storageKey = 'sinh-vtk-reading-settings';
  const defaults = { theme: 'light', warmth: 0, font: 'default', size: 100, spacing: 1.6 };
  const themes = ['light', 'dark'];
  const fonts = ['default', 'sans', 'serif', 'mono'];
  const limits = { warmth: [0, 100], size: [85, 150], spacing: [1.3, 2.2] };
  const root = document.documentElement;

  function readSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey)) ?? {};
      const settings = { ...defaults };
      if (themes.includes(saved.theme)) settings.theme = saved.theme;
      if (fonts.includes(saved.font)) settings.font = saved.font;
      for (const [key, [min, max]] of Object.entries(limits)) {
        if (Number.isFinite(saved[key])) settings[key] = Math.min(max, Math.max(min, saved[key]));
      }
      return settings;
    } catch {
      return { ...defaults };
    }
  }

  function apply(settings) {
    root.dataset.readingTheme = settings.theme;
    root.dataset.readingFont = settings.font;
    root.style.setProperty('--reading-warmth', `${settings.warmth}%`);
    root.style.setProperty('--reading-scale', settings.size / 100);
    root.style.setProperty('--reading-spacing', settings.spacing);
  }

  let settings = readSettings();
  apply(settings);

  function mount() {
    const actions = document.querySelector('.site-header .article-nav') ?? document.querySelector('.site-header > .container');
    if (!actions) return;

    const menu = document.createElement('details');
    menu.className = 'reading-settings';
    menu.innerHTML = `
      <summary class="header-button reading-settings-toggle" aria-label="Tùy chỉnh không gian đọc" title="Tùy chỉnh không gian đọc">
        <span aria-hidden="true">⚙︎</span>
      </summary>
      <section class="reading-settings-panel" aria-labelledby="reading-settings-title">
        <h2 id="reading-settings-title">Tùy chỉnh không gian đọc</h2>
        <label for="reading-theme">Giao diện</label>
        <select id="reading-theme" name="theme">
          <option value="light">Sáng</option>
          <option value="dark">Tối</option>
        </select>
        <label for="reading-warmth">Độ ấm nền <output for="reading-warmth"></output></label>
        <input id="reading-warmth" name="warmth" type="range" min="0" max="100" step="5">
        <label for="reading-font">Phông chữ</label>
        <select id="reading-font" name="font">
          <option value="default">Mặc định</option>
          <option value="sans">Không chân</option>
          <option value="serif">Có chân</option>
          <option value="mono">Đơn cách</option>
        </select>
        <label for="reading-size">Cỡ chữ <output for="reading-size"></output></label>
        <input id="reading-size" name="size" type="range" min="85" max="150" step="5">
        <label for="reading-spacing">Giãn dòng <output for="reading-spacing"></output></label>
        <input id="reading-spacing" name="spacing" type="range" min="1.3" max="2.2" step=".1">
        <button type="button" class="header-button reading-settings-reset">Về mặc định</button>
      </section>`;
    actions.append(menu);

    const controls = menu.querySelectorAll('select, input');
    const toggle = menu.querySelector('summary');
    const valueLabels = {
      warmth: value => `${value}%`,
      size: value => `${value}%`,
      spacing: value => `${value.toFixed(1).replace('.', ',')}×`,
    };

    function updateControls() {
      for (const control of controls) {
        const value = settings[control.name];
        control.value = value;
        const label = valueLabels[control.name]?.(value);
        if (label) {
          menu.querySelector(`output[for="${control.id}"]`).textContent = label;
          control.setAttribute('aria-valuetext', label);
        }
      }
    }

    function updateSettings() {
      apply(settings);
      updateControls();
      try {
        localStorage.setItem(storageKey, JSON.stringify(settings));
      } catch {
        // Settings still apply to this page when browser storage is unavailable.
      }
    }

    for (const control of controls) {
      control.addEventListener(control.type === 'range' ? 'input' : 'change', () => {
        settings[control.name] = control.type === 'range' ? control.valueAsNumber : control.value;
        updateSettings();
      });
    }
    menu.querySelector('button').addEventListener('click', () => {
      settings = { ...defaults };
      updateSettings();
    });
    menu.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !menu.open) return;
      event.preventDefault();
      event.stopPropagation();
      menu.open = false;
      toggle.focus();
    });
    document.addEventListener('click', event => {
      if (!menu.contains(event.target)) menu.open = false;
    });

    function reloadSettings() {
      settings = readSettings();
      apply(settings);
      updateControls();
    }
    window.addEventListener('storage', event => {
      if (event.key === storageKey || event.key === null) reloadSettings();
    });
    window.addEventListener('pageshow', event => {
      if (event.persisted) reloadSettings();
    });
    updateControls();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();
