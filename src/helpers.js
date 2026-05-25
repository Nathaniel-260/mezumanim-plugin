/* ============================================================
   helpers.js — pure utility functions (no Otzaria deps)
   ============================================================ */
window.MZ = window.MZ || {};

(() => {
  const H = {};

  // ---------- HTML / strings ----------
  H.escapeHtml = (str) => String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  H.truncate = (str, n) => {
    str = String(str ?? '');
    return str.length > n ? str.slice(0, n - 1) + '…' : str;
  };

  // ---------- Color ----------
  H.hexToRgba = (hex, alpha) => {
    if (!hex || typeof hex !== 'string' || hex[0] !== '#' || hex.length < 7) return hex;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    if ([r, g, b].some(Number.isNaN)) return hex;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };

  // ---------- Dates ----------
  H.todayISOFromDate = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  H.todayISO = () => H.todayISOFromDate(new Date());

  H.addDays = (iso, days) => {
    const d = new Date(iso + 'T00:00:00');
    d.setDate(d.getDate() + days);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  H.daysBetween = (isoA, isoB) => {
    const a = new Date(isoA + 'T00:00:00');
    const b = new Date(isoB + 'T00:00:00');
    return Math.round((b - a) / 86400000);
  };

  H.isSaturday = (iso) => {
    const d = new Date(iso + 'T00:00:00');
    return d.getDay() === 6;
  };

  /**
   * Like addDays, but skips any weekday in `skipDays` (Set of 0..6, JS day-of-week).
   * If the result lands on a skipped day, nudges forward until it doesn't.
   * Safety-bounded so a bad skipDays={0..6} can't infinite-loop.
   */
  H.addDaysSkipping = (iso, days, skipDays) => {
    let r = H.addDays(iso, days);
    if (!skipDays || skipDays.size === 0) return r;
    if (skipDays.size >= 7) return r; // would loop forever; bail
    let safety = 0;
    while (safety++ < 10 && skipDays.has(new Date(r + 'T00:00:00').getDay())) {
      r = H.addDays(r, 1);
    }
    return r;
  };

  /** Back-compat alias — skips Saturday only. */
  H.addDaysSkipShabbat = (iso, days) => H.addDaysSkipping(iso, days, new Set([6]));

  /** Returns true if the ISO date falls on any day in the given skip set. */
  H.isSkippedDay = (iso, skipDays) => {
    if (!skipDays || skipDays.size === 0) return false;
    return skipDays.has(new Date(iso + 'T00:00:00').getDay());
  };

  H.formatDueShort = (iso) => {
    if (!iso) return '—';
    const today = H.todayISO();
    if (iso === today) return 'היום';
    if (iso === H.addDays(today, 1)) return 'מחר';
    if (iso === H.addDays(today, -1)) return 'אתמול';
    if (iso < today) {
      const days = H.daysBetween(iso, today);
      return `לפני ${days} ימים`;
    }
    const d = new Date(iso + 'T00:00:00');
    return d.toLocaleDateString('he-IL', { day: 'numeric', month: 'short' });
  };

  H.formatTotalTime = (seconds) => {
    if (!seconds) return '0ד׳';
    const h = Math.floor(seconds / 3600);
    const m = Math.round((seconds % 3600) / 60);
    if (h > 0) return `${h}ש׳ ${m}ד׳`;
    return `${m}ד׳`;
  };

  // ---------- Gematria (Hebrew numerals) ----------
  // Convert 1..399 to Hebrew letters. Used for day-of-month (1..30) and
  // for short year (e.g. 5786 → 786 → תשפ"ו). Handles ט"ו/ט"ז special-case.
  const GEMATRIA_ONES = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
  const GEMATRIA_TENS = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'];
  const GEMATRIA_HUNDREDS = ['', 'ק', 'ר', 'ש', 'ת'];

  H.toGematria = (n) => {
    n = Math.floor(Number(n) || 0);
    if (n <= 0) return '';
    let out = '';
    // Hundreds beyond ת use ת + remainder (e.g. 500 = תק)
    while (n >= 400) {
      out += 'ת';
      n -= 400;
    }
    if (n >= 100) {
      out += GEMATRIA_HUNDREDS[Math.floor(n / 100)];
      n %= 100;
    }
    // ט"ו/ט"ז — never write יה/יו (a Name of Hashem)
    if (n === 15) { out += 'טו'; n = 0; }
    else if (n === 16) { out += 'טז'; n = 0; }
    if (n >= 10) {
      out += GEMATRIA_TENS[Math.floor(n / 10)];
      n %= 10;
    }
    if (n > 0) out += GEMATRIA_ONES[n];

    // Insert geresh/gershayim per standard convention:
    //   - single letter → trailing geresh:  א'
    //   - two or more   → gershayim before the last letter:  תשפ"ו
    if (out.length === 1) return out + '׳';
    return out.slice(0, -1) + '״' + out.slice(-1);
  };

  H.formatHebrewDate = (jd) => {
    if (!jd) return '';
    // Convert 5786 → 786 (drop the millennium ה, like standard Hebrew dating).
    const shortYear = jd.year % 1000;
    const dayHe = H.toGematria(jd.day);
    const yearHe = H.toGematria(shortYear);
    return `${dayHe} ב${jd.monthName} ${yearHe}`;
  };

  // ---------- FluentUI-style SVG icons ----------
  // Inline SVG paths in the visual style of FluentUI System Icons (24px regular).
  // All icons inherit text color via `fill="currentColor"` so they pick up the
  // surrounding theme. Stroke-free where possible — pure filled paths render
  // crisp at the small sizes used here.
  const ICON_PATHS = {
    play: 'M8.05 4.13a1.5 1.5 0 0 0-2.3 1.27v13.2c0 1.18 1.3 1.9 2.3 1.27l10.4-6.6a1.5 1.5 0 0 0 0-2.54L8.05 4.13Z',
    dismiss: 'M4.4 4.55a.75.75 0 0 1 1.05-.04l.06.05L12 10.94l6.49-6.5a.75.75 0 0 1 1.11 1l-.05.06L13.06 12l6.49 6.5a.75.75 0 0 1-.99 1.11l-.06-.05L12 13.06l-6.49 6.5a.75.75 0 0 1-1.11-1l.05-.06L10.94 12 4.45 5.5a.75.75 0 0 1-.05-.95Z',
    book: 'M5 3.5A1.5 1.5 0 0 1 6.5 2H18a2 2 0 0 1 2 2v15.5a.5.5 0 0 1-.5.5H6.75c-.97 0-1.75.78-1.75 1.75 0 .14-.11.25-.25.25H4a1 1 0 0 1-1-1V4.5A1.5 1.5 0 0 1 5 3.5H5Zm1.5 16h12V4H6.5v15.5Zm2-12.25c0-.41.34-.75.75-.75h6.5a.75.75 0 0 1 0 1.5h-6.5a.75.75 0 0 1-.75-.75Zm0 3.25c0-.41.34-.75.75-.75h6.5a.75.75 0 0 1 0 1.5h-6.5a.75.75 0 0 1-.75-.75Z',
    fire: 'M12.06 2.13a1 1 0 0 1 1.43.18c1.32 1.7 2.1 3.06 2.4 4.08.16.55.21 1.06.13 1.55a3 3 0 0 1-.4 1.07c.75-.23 1.45-.7 2.07-1.43a1 1 0 0 1 1.74.5c.4 2.04.31 3.85-.36 5.38a7 7 0 0 1-3.06 3.36c-2.2 1.24-4.97 1.32-7.27 0a7 7 0 0 1-3.06-3.4c-.67-1.53-.74-3.34-.21-5.42a1 1 0 0 1 1.75-.4c.86 1.02 1.74 1.5 2.65 1.5.43 0 .8-.27 1.07-.85.3-.65.42-1.6.27-2.94-.16-1.42.51-2.62 1.85-3.18Z',
    arrowClockwise: 'M12 4.5a7.5 7.5 0 0 1 5.36 2.25H15.5a.75.75 0 0 0 0 1.5h4.25A.75.75 0 0 0 20.5 7.5V3.25a.75.75 0 0 0-1.5 0v2.05A9 9 0 1 0 21 12a.75.75 0 0 0-1.5 0A7.5 7.5 0 1 1 12 4.5Z',
    subtract: 'M5.25 11.25h13.5a.75.75 0 0 1 0 1.5H5.25a.75.75 0 0 1 0-1.5Z',
    checkmark: 'M8.5 16.59 4.7 12.8a1 1 0 1 0-1.4 1.42l4.5 4.5a1 1 0 0 0 1.41 0L20.7 7.21a1 1 0 0 0-1.4-1.42L8.5 16.59Z',
    skipNext: 'M5.5 4.5a1 1 0 0 0-1.55-.83l-9 6a1 1 0 0 0 0 1.66l9 6A1 1 0 0 0 5.5 16.5v-4l8.95 5.83A1 1 0 0 0 16 17.5v-11a1 1 0 0 0-1.55-.83L5.5 11.5v-7ZM18 5a1 1 0 0 1 1 1v12a1 1 0 1 1-2 0V6a1 1 0 0 1 1-1Z',
    moon: 'M9.5 2a.5.5 0 0 1 .5.55 8 8 0 0 0 11.45 8.04.5.5 0 0 1 .7.62A10 10 0 1 1 9.06 2.04.5.5 0 0 1 9.5 2Z',
    warning: 'M10.91 2.78c.5-.87 1.69-.87 2.18 0l8.6 15a1.25 1.25 0 0 1-1.09 1.87H3.4a1.25 1.25 0 0 1-1.09-1.87l8.6-15ZM12 8a.75.75 0 0 0-.75.75v4.5a.75.75 0 0 0 1.5 0v-4.5A.75.75 0 0 0 12 8Zm0 8.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z',
    edit: 'M16.04 3.55a2.6 2.6 0 0 1 3.67 3.67l-.13.13-1.06 1.06-3.67-3.66 1.06-1.07.13-.13ZM13.78 5.8 4.32 15.27a1.6 1.6 0 0 0-.44.83l-.85 4.1a.5.5 0 0 0 .59.59l4.1-.85c.31-.07.6-.22.83-.44l9.47-9.47-3.67-3.66Z',
    add: 'M12 2.75a.75.75 0 0 1 .75.75v7.75h7.75a.75.75 0 0 1 0 1.5h-7.75v7.75a.75.75 0 0 1-1.5 0v-7.75H3.5a.75.75 0 0 1 0-1.5h7.75V3.5a.75.75 0 0 1 .75-.75Z',
  };

  H.iconSvg = (name, opts = {}) => {
    const path = ICON_PATHS[name];
    if (!path) return '';
    const size = opts.size || 20;
    return `<svg class="mz-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${path}"/></svg>`;
  };

  H.icon = (name, opts = {}) => {
    const span = document.createElement('span');
    span.className = 'mz-icon-wrap';
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = H.iconSvg(name, opts);
    return span;
  };

  // ---------- DOM ----------
  H.$ = (sel, root) => (root || document).querySelector(sel);
  H.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  H.el = (tag, props = {}, ...children) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') e.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') e.innerHTML = v;
      else if (v === false || v == null) continue;
      else if (v === true) e.setAttribute(k, '');
      else e.setAttribute(k, v);
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return e;
  };

  // ---------- Async helpers ----------
  H.debounce = (fn, ms = 250) => {
    let t = null;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  };

  H.sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- Markdown lite (paragraphs + bold + headings) ----------
  H.renderMarkdownLite = (text) => {
    if (!text) return '';
    const esc = H.escapeHtml(text);
    return esc
      .replace(/^### (.+)$/gm, '<h4 style="color:var(--color-primary);margin:6px 0;">$1</h4>')
      .replace(/^## (.+)$/gm, '<h3 style="color:var(--color-primary);margin:8px 0;">$1</h3>')
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/\*(.+?)\*/g, '<i>$1</i>');
  };

  // ---------- Toast ----------
  let toastTimer = null;
  H.toast = (msg, type = 'info') => {
    const el = document.getElementById('toast');
    if (!el) return;
    el.className = 'toast show' + (type === 'error' ? ' error' : type === 'success' ? ' success' : '');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => { el.hidden = true; }, 220);
    }, 2400);
  };

  // ---------- Theme ----------
  H.applyTheme = (theme) => {
    if (!theme?.colorScheme) return;
    const cs = theme.colorScheme;
    const r = document.documentElement;
    const mapping = {
      '--color-primary': cs.primary,
      '--color-on-primary': cs.onPrimary,
      '--color-secondary': cs.secondary,
      '--color-on-secondary': cs.onSecondary,
      '--color-surface': cs.surface,
      '--color-on-surface': cs.onSurface,
      '--color-surface-container-highest': cs.surfaceContainerHighest,
      '--color-error': cs.error,
      '--color-on-error': cs.onError,
      '--color-outline': cs.outline,
    };
    for (const [k, v] of Object.entries(mapping)) {
      if (v) r.style.setProperty(k, v);
    }
    if (cs.primary) r.style.setProperty('--color-primary-subtle', H.hexToRgba(cs.primary, 0.12));
    if (cs.secondary) r.style.setProperty('--color-secondary-subtle', H.hexToRgba(cs.secondary, 0.12));

    document.body.classList.toggle('dark-mode', theme.mode === 'dark');

    if (theme.typography) {
      const t = theme.typography;
      // Keep our wider fallback chain after the host's preferred face — so if
      // the host font is missing for some glyphs (rare Hebrew vowels, math)
      // we still render cleanly instead of dropping to plain Times.
      if (t.fontFamily) r.style.setProperty('--font-main',
        `'${t.fontFamily}', 'Frank Ruhl Libre', 'Narkisim', 'David', 'Segoe UI', 'Heebo', serif`);
      if (t.fontSize) r.style.setProperty('--font-size-base', `${t.fontSize}px`);
      if (t.lineHeight) r.style.setProperty('--line-height', String(t.lineHeight));
    }
    // Now that real colors + fonts are set, reveal the UI. Done after the
    // setProperty calls so the first paint already uses the correct theme.
    document.body.classList.add('theme-ready');
  };

  // ---------- Otzaria RPC wrapper with throttle + retry on rate-limit ----------
  // The host enforces a rate limit; bursts of publishedData.upsert / storage.get
  // were getting rejected. We serialize calls with a small inter-call delay
  // (token-bucket style) and retry on "Rate limit exceeded" with backoff.
  const RPC_MIN_INTERVAL_MS = 80;   // ~12.5 calls/sec ceiling
  const RPC_MAX_RETRIES = 4;
  const RPC_BACKOFF_MS = [200, 500, 1200, 3000];
  let lastCallAt = 0;
  let inFlight = Promise.resolve();

  function isRateLimitError(msg) {
    return typeof msg === 'string' && /rate limit/i.test(msg);
  }

  async function rawCall(method, params) {
    const since = Date.now() - lastCallAt;
    if (since < RPC_MIN_INTERVAL_MS) await H.sleep(RPC_MIN_INTERVAL_MS - since);
    lastCallAt = Date.now();
    const res = await window.Otzaria.call(method, params || {});
    if (!res?.success) {
      const msg = res?.error?.message || `${method} failed`;
      const err = new Error(msg);
      err.code = res?.error?.code;
      throw err;
    }
    return res.data;
  }

  H.call = (method, params) => {
    // Chain after the previous call so the global cadence stays under the limit.
    const next = inFlight.then(async () => {
      let lastErr = null;
      for (let attempt = 0; attempt <= RPC_MAX_RETRIES; attempt++) {
        try {
          return await rawCall(method, params);
        } catch (e) {
          lastErr = e;
          if (!isRateLimitError(e.message) || attempt === RPC_MAX_RETRIES) throw e;
          const wait = RPC_BACKOFF_MS[Math.min(attempt, RPC_BACKOFF_MS.length - 1)];
          await H.sleep(wait);
        }
      }
      throw lastErr; // unreachable
    });
    // Don't let one failure block the chain
    inFlight = next.catch(() => {});
    return next;
  };

  H.tryCall = async (method, params) => {
    try {
      return await H.call(method, params);
    } catch (e) {
      console.warn(`[MZ] ${method} failed:`, e.message);
      return null;
    }
  };

  // ---------- Host toast (prefers UiSnack via in-app notification) ----------
  H.hostToast = async (msg, type = 'info') => {
    const perms = window.MZ?.State?.permissions || new Set();
    if (perms.has('notifications.send')) {
      const ok = await H.tryCall('notifications.showInApp', { message: msg, type });
      if (ok !== null) return;
    }
    if (perms.has('ui.feedback')) {
      const method = type === 'error' ? 'ui.showError' : type === 'success' ? 'ui.showSuccess' : 'ui.showMessage';
      const ok = await H.tryCall(method, { message: msg });
      if (ok !== null) return;
    }
    H.toast(msg, type);
  };

  H.hostConfirm = async ({ title, content, danger = false, subtitle }) => {
    const perms = window.MZ?.State?.permissions || new Set();
    if (perms.has('ui.feedback')) {
      const method = danger ? 'ui.showWarning' : 'ui.showConfirm';
      const data = await H.tryCall(method, { title, content, ...(subtitle ? { subtitle } : {}) });
      return !!data?.confirmed;
    }
    return window.confirm(`${title}\n\n${content}${subtitle ? '\n\n' + subtitle : ''}`);
  };

  window.MZ.H = H;
})();
