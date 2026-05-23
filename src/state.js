/* ============================================================
   state.js — shared mutable state + persistence orchestration
   ============================================================ */
window.MZ = window.MZ || {};

(() => {
  const Store = window.MZ.Store;

  const State = {
    units: [],
    settings: JSON.parse(JSON.stringify(Store.DEFAULT_SETTINGS)),
    streak: { current: 0, longest: 0, lastReviewDate: null },
    permissions: new Set(),
    jewishDate: null,
    currentReaderRef: null,
    activeRoute: 'today',
    editingUnitId: null,
    review: null,
    bookListCache: null, // for autocomplete
    listeners: new Map(),
    onboarded: false,
  };

  State.has = (perm) => State.permissions.has(perm);

  State.findUnit = (id) => State.units.find((u) => u.id === id);

  State.replaceUnit = (unit) => {
    const i = State.units.findIndex((u) => u.id === unit.id);
    if (i >= 0) State.units[i] = unit;
  };

  State.removeUnit = (id) => {
    State.units = State.units.filter((u) => u.id !== id);
  };

  // All persistence is fire-and-forget — Store.save* queues to a write queue
  // that flushes in the background (see store.js). UI never blocks on RPC.
  State.persistUnits = () => { Store.saveUnits(State.units); };
  State.persistSettings = () => { Store.saveSettings(State.settings); };
  State.persistStreak = () => { Store.saveStreak(State.streak); };

  /** Pub/sub for cross-module updates (e.g. when units change, refresh today). */
  State.on = (event, cb) => {
    if (!State.listeners.has(event)) State.listeners.set(event, new Set());
    State.listeners.get(event).add(cb);
    return () => State.listeners.get(event)?.delete(cb);
  };

  State.emit = (event, payload) => {
    const set = State.listeners.get(event);
    if (!set) return;
    for (const cb of set) {
      try { cb(payload); } catch (e) { console.error('[MZ] listener failed', event, e); }
    }
  };

  /**
   * Called after any change that could affect today's queue.
   * Sync, fire-and-forget — never await this. Storage write goes to the
   * background queue; UI updates immediately via the 'units-changed' event;
   * reminders/calendar refresh runs debounced in the background.
   */
  State.markChanged = () => {
    State.persistUnits();
    State.emit('units-changed');
    if (window.MZ?.Reminders?.refreshSoon) window.MZ.Reminders.refreshSoon();
  };

  window.MZ.State = State;
})();
