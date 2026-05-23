/* ============================================================
   store.js — persistence over Otzaria.storage.*
   ============================================================ */
window.MZ = window.MZ || {};

(() => {
  const H = window.MZ.H;

  const KEYS = Object.freeze({
    UNITS: 'mz:units:v1',
    SETTINGS: 'mz:settings:v1',
    STREAK: 'mz:streak:v1',
    SCHEDULED: 'mz:reminders:v1',
    ONBOARDED: 'mz:onboarded:v1',
    PUBLISHED: 'mz:published:v1', // tracks calendar.event records we published
  });

  const DEFAULT_SETTINGS = {
    // Defaults now mirror "אור עולם" (the only built-in template),
    // with 5 daily reviews instead of 7.
    phaseTargets: { learn: 4, drill: 8, daily: 5, weekly: 4 },
    spacing: { learn: 1, drill: 0, daily: 1, weekly: 7, monthly: 30 },
    reminders: {
      enabled: true,
      dailyAt: '21:00',
      respectShabbat: true,
      respectYomTov: true,
      smartTimeAfterTzet: false, // when true, schedule after tzet kochavim
    },
    showHebrewDate: true,
    skipShabbat: false,         // when true, nextDue never lands on Shabbat
    skipFriday: false,          // when true, nextDue never lands on Friday (ערב שבת)
    // "חזרה קצרה ביום ראשון" — per the original 4-8-5 method: the 5 reviews in
    // the week after initial learning include a SHORT review on Sunday rather
    // than a full one. UI surfaces this as a "קצרה" badge.
    shortReviewOnSunday: true,
    // "כלל 24 שעות" — ה־PDF המקורי מדגיש שחזרה מתעכבת מעבר ל־24 שעה
    // דורשת פיצוי. כאשר מופעל, יחידות ב־DAILY שלא נחזרו עליהן מעל 24 שעות
    // מסומנות באזהרה ב־UI.
    enforce24HourRule: false,
    highlightInReader: true,
    publishToCalendar: false,
    showSuggestionBanner: true,
    activeTemplate: 'or-olam',
    customTemplates: [], // user-defined templates (see engine.normalizeTemplate)
    selfTestMode: false, // when true, review starts with summary hidden
  };

  async function get(key, fallback) {
    // Pending writes are the freshest source of truth — read from them first
    // so a get() right after a queued set() doesn't return stale data.
    if (pendingWrites.has(key)) {
      const v = pendingWrites.get(key);
      return v == null ? fallback : v;
    }
    try {
      const data = await H.call('storage.get', { key });
      return data == null ? fallback : data;
    } catch (e) {
      console.warn('[MZ] storage.get failed', key, e.message);
      return fallback;
    }
  }

  // ---------- Write queue (coalesces rapid writes, survives close best-effort) ----------
  // Short delay = snappy. 200ms is enough to coalesce a burst (e.g. multiple
  // keystrokes or a chain of state changes) without making the user wait.
  const FLUSH_DELAY_MS = 200;
  const pendingWrites = new Map(); // key -> latest pending value
  let flushTimer = null;
  let flushing = null; // Promise of in-flight flush

  function scheduleFlush() {
    if (flushTimer != null) return;
    flushTimer = setTimeout(() => { flushTimer = null; flushNow(); }, FLUSH_DELAY_MS);
  }

  async function flushNow() {
    if (flushing) return flushing;
    if (pendingWrites.size === 0) return;

    flushing = (async () => {
      let failed = false;
      // Drain the queue in insertion order, so the latest value per key wins.
      while (pendingWrites.size > 0) {
        const batch = Array.from(pendingWrites.entries());
        pendingWrites.clear();
        for (const [key, value] of batch) {
          try {
            await H.call('storage.set', { key, value });
          } catch (e) {
            console.error('[MZ] storage.set failed', key, e.message);
            failed = true;
            // Re-queue only if no newer write came in for this key during flight.
            if (!pendingWrites.has(key)) pendingWrites.set(key, value);
            break;
          }
        }
        if (failed) break;
      }
      if (failed) {
        H.toast('שגיאת שמירה — ננסה שוב', 'error');
        // Try again on next change tick; don't hammer.
      }
    })();

    try { await flushing; }
    finally { flushing = null; }
  }

  /** Queue a write (debounced). Returns immediately. */
  function queueSet(key, value) {
    pendingWrites.set(key, value);
    scheduleFlush();
    return true;
  }

  /** Force-flush all pending writes synchronously (kicks off, may not finish before unload). */
  function flushAllSync() {
    if (flushTimer != null) { clearTimeout(flushTimer); flushTimer = null; }
    // Best-effort: fire-and-forget. The host RPC layer may or may not finish in time.
    flushNow();
  }

  async function set(key, value) {
    queueSet(key, value);
    return true;
  }

  /** Explicit immediate write (awaits the RPC) — for critical save points like settings. */
  async function setNow(key, value) {
    pendingWrites.set(key, value);
    if (flushTimer != null) { clearTimeout(flushTimer); flushTimer = null; }
    await flushNow();
    return true;
  }

  async function remove(key) {
    pendingWrites.delete(key);
    try { await H.call('storage.remove', { key }); return true; }
    catch { return false; }
  }

  // ---------- Typed accessors ----------
  const Store = {
    KEYS,
    DEFAULT_SETTINGS,

    loadUnits: () => get(KEYS.UNITS, []),
    saveUnits: (units) => set(KEYS.UNITS, units),

    loadSettings: async () => {
      const s = await get(KEYS.SETTINGS, null);
      if (!s) return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
      return {
        ...DEFAULT_SETTINGS,
        ...s,
        phaseTargets: { ...DEFAULT_SETTINGS.phaseTargets, ...(s.phaseTargets || {}) },
        spacing: { ...DEFAULT_SETTINGS.spacing, ...(s.spacing || {}) },
        reminders: { ...DEFAULT_SETTINGS.reminders, ...(s.reminders || {}) },
      };
    },
    saveSettings: (s) => set(KEYS.SETTINGS, s),

    loadStreak: () => get(KEYS.STREAK, { current: 0, longest: 0, lastReviewDate: null }),
    saveStreak: (s) => set(KEYS.STREAK, s),

    loadScheduled: () => get(KEYS.SCHEDULED, { byUnit: {}, daily: [] }),
    saveScheduled: (s) => set(KEYS.SCHEDULED, s),

    loadOnboarded: () => get(KEYS.ONBOARDED, false),
    saveOnboarded: (v) => set(KEYS.ONBOARDED, !!v),

    loadPublished: () => get(KEYS.PUBLISHED, {}),
    savePublished: (m) => set(KEYS.PUBLISHED, m),

    flushNow,
    flushAllSync,
    setNow, // immediate, awaited write — use for critical saves
    hasPending: () => pendingWrites.size > 0,

    raw: { get, set, remove },
  };

  window.MZ.Store = Store;
})();
