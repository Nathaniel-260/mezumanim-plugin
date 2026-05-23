/* ============================================================
   app.js — boot, router, top-level wiring
   ============================================================ */
(() => {
  const H = window.MZ.H;
  const State = window.MZ.State;
  const Store = window.MZ.Store;
  const Engine = window.MZ.Engine;
  const Reminders = window.MZ.Reminders;
  const ReaderLink = window.MZ.ReaderLink;
  const Views = window.MZ.Views;

  const ROUTES = {
    today: Views.Today,
    upcoming: Views.Upcoming,
    units: Views.Units,
    plans: Views.Plans,
    stats: Views.Stats,
    settings: Views.Settings,
    onboarding: Views.Onboarding,
  };

  function go(route) {
    if (!ROUTES[route]) route = 'today';
    State.activeRoute = route;
    for (const tab of H.$$('.tab')) {
      tab.classList.toggle('active', tab.dataset.route === route);
    }
    const view = H.$('#view');
    view.innerHTML = '';
    ROUTES[route].render(view);
  }

  function paintStreak() {
    const el = H.$('#streak .streak-num');
    if (el) el.textContent = String(State.streak.current || 0);
  }

  async function refreshHebrewDate() {
    const el = H.$('#hebDate');
    if (!el) return;
    if (!State.has('calendar.read') || !State.settings.showHebrewDate) {
      el.textContent = new Date().toLocaleDateString('he-IL', {
        day: 'numeric', month: 'long', year: 'numeric',
      });
      return;
    }
    const jd = await H.tryCall('calendar.getJewishDate');
    if (jd) {
      State.jewishDate = jd;
      el.textContent = H.formatHebrewDate(jd);
    } else {
      el.textContent = new Date().toLocaleDateString('he-IL');
    }
  }

  /**
   * Block browser-level zoom inside the plugin webview.
   * The plugin already provides per-setting font-size control via the host
   * theme — Ctrl+wheel / Ctrl+/- zoom on top of that just breaks the layout
   * (overlays clip, badges wrap awkwardly). Note: passive:false is required
   * so preventDefault on `wheel` actually takes effect.
   */
  function blockBrowserZoom() {
    document.addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
    }, { passive: false });

    document.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      // '+'/'='/'-'/'_'/'0' — all the common zoom shortcuts
      const k = e.key;
      if (k === '+' || k === '-' || k === '=' || k === '_' || k === '0') {
        e.preventDefault();
      }
    });

    // Touchpad pinch-zoom on some platforms is reported via gesture events.
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('gesturechange', (e) => e.preventDefault());
  }

  /**
   * Fallback in case `plugin.boot` doesn't arrive within 500ms — reveal the
   * UI anyway so the user isn't staring at a blank screen. The default M3
   * palette in the CSS is the placeholder, and the real theme will override
   * it when it eventually arrives.
   */
  function revealIfStuck() {
    setTimeout(() => {
      if (!document.body.classList.contains('theme-ready')) {
        document.body.classList.add('theme-ready');
      }
    }, 500);
  }

  /** Inflate any [data-icon] elements with the FluentUI-style SVG icon. */
  function inflateIcons(root) {
    const scope = root || document;
    for (const el of scope.querySelectorAll('[data-icon]')) {
      if (el.dataset.iconReady === '1') continue;
      const name = el.dataset.icon;
      // For .big-btn the label <span> should come *after* the icon — so prepend.
      el.insertAdjacentHTML('afterbegin', H.iconSvg(name));
      el.dataset.iconReady = '1';
    }
  }

  function wireTabs() {
    for (const tab of H.$$('.tab')) {
      tab.addEventListener('click', () => go(tab.dataset.route));
    }
    H.$('#startRound').addEventListener('click', () => {
      const queue = Engine.buildTodayQueue(State.units).map((u) => u.id);
      if (queue.length === 0) {
        H.hostToast('אין יחידות בתור היום', 'info');
        return;
      }
      window.MZ.Views.Review.startRound(queue);
    });
  }

  async function boot(payload) {
    // Theme first — even before storage so the UI renders correctly
    if (payload?.theme) H.applyTheme(payload.theme);
    State.permissions = new Set(payload?.permissions || []);

    // Persisted state
    const [units, settings, streak, onboarded] = await Promise.all([
      Store.loadUnits(),
      Store.loadSettings(),
      Store.loadStreak(),
      Store.loadOnboarded(),
    ]);
    State.units = Array.isArray(units) ? units : [];
    State.settings = settings;
    State.streak = streak;
    State.onboarded = !!onboarded;

    // Wire UI
    inflateIcons();
    wireTabs();
    Views.UnitEditor.wire();
    Views.Review.wire();
    paintStreak();

    // Host integrations (non-blocking)
    Promise.allSettled([
      refreshHebrewDate(),
      ReaderLink.registerContextMenu(),
      Reminders.requestPermissionIfNeeded(),
      Reminders.refreshAll(),
      maybeWatchReaderRef(),
    ]);

    // Initial route
    if (!State.onboarded && State.units.length === 0) {
      go('onboarding');
    } else {
      go('today');
    }

    // Remove the boot splash from the layout after its fade-out completes,
    // so it never traps clicks on hidden UI underneath.
    const splash = H.$('#bootSplash');
    if (splash) {
      setTimeout(() => splash.classList.add('gone'), 350);
    }
  }

  async function maybeWatchReaderRef() {
    if (!State.has('events.subscribe:reader.current_ref_changed')) return;
    // Initial fetch
    if (State.has('reader.open')) {
      const ref = await H.tryCall('reader.getCurrentRef');
      if (ref) ReaderLink.onCurrentRefChanged(ref);
    }
  }

  // ---------- Listeners ----------
  // Debounced re-render — multiple markChanged in a single tick (autosave +
  // streak update + persist) coalesce into one paint. Also skipped while
  // an overlay covers the view (review/editor) — that would be wasted paint.
  let renderTimer = null;
  function scheduleRender() {
    if (renderTimer != null) return;
    renderTimer = setTimeout(() => {
      renderTimer = null;
      if (!H.$('#reviewOverlay').hidden) return;     // overlay covers the view
      if (!H.$('#unitOverlay').hidden) return;       // editor covers the view
      const route = State.activeRoute;
      if (route === 'today' || route === 'upcoming' || route === 'units' || route === 'stats') {
        go(route);
      }
    }, 50);
  }

  State.on('units-changed', scheduleRender);

  State.on('reader-location-changed', () => {
    if (State.activeRoute === 'today') go('today');
  });

  // ---------- Otzaria SDK events ----------
  blockBrowserZoom();
  revealIfStuck();
  window.Otzaria.on('plugin.boot', boot);

  window.Otzaria.on('theme.changed', (theme) => H.applyTheme(theme));

  window.Otzaria.on('plugin.permissions_changed', async (p) => {
    State.permissions = new Set(p?.permissions || []);
    // Re-register integrations that depend on permissions
    await ReaderLink.registerContextMenu();
    await Reminders.requestPermissionIfNeeded();
    await Reminders.refreshAll();
  });

  window.Otzaria.on('calendar.date_changed', () => {
    // Invalidate calendar cache — the date rolled over (or shifted), so
    // cached Jewish-date / daily-times results from yesterday are stale.
    Reminders.invalidateCalendarCache?.();
    refreshHebrewDate();
    if (State.activeRoute === 'today' || State.activeRoute === 'upcoming') go(State.activeRoute);
    Reminders.refreshSoon();
  });

  window.Otzaria.on('reader.context_menu_item_clicked', (data) => {
    ReaderLink.handleContextMenuClick(data);
  });

  window.Otzaria.on('reader.current_ref_changed', (loc) => {
    ReaderLink.onCurrentRefChanged(loc);
  });

  // ---------- Lifecycle: flush pending writes on close/hide ----------
  // The Otzaria SDK has no plugin.unload event (verified in API_REFERENCE.md).
  // Best-effort: trigger a flush on the browser-level lifecycle events.
  // Async RPC may not finish before unload, but on visibilitychange (tab hidden)
  // it usually does. The autosave debounce keeps the at-risk window small.
  function flushOnExit() {
    try { Store.flushAllSync(); } catch (e) { console.warn('[MZ] flush failed', e); }
  }

  window.addEventListener('beforeunload', flushOnExit);
  window.addEventListener('pagehide', flushOnExit);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushOnExit();
  });
  // Window losing focus inside the host app is also a useful checkpoint.
  window.addEventListener('blur', flushOnExit);

  // ---------- Public API ----------
  window.MZ.App = { go, paintStreak, refreshHebrewDate, inflateIcons };
})();
