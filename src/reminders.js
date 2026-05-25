/* ============================================================
   reminders.js — system notifications + Shabbat/Yom Tov awareness
   ============================================================ */
window.MZ = window.MZ || {};

(() => {
  const H = window.MZ.H;
  const State = window.MZ.State;
  const Store = window.MZ.Store;
  const Engine = window.MZ.Engine;

  const Reminders = {};

  // ---------- Calendar cache (session-scoped, invalidated on date_changed) ----------
  // Without this we'd call calendar.getJewishDate / getDailyTimes once per
  // future-date check during scheduling — burning the host's rate limit.
  const calCache = new Map(); // key = `${method}:${iso||'today'}` → data
  Reminders.invalidateCalendarCache = () => calCache.clear();

  async function cachedCall(method, params = {}) {
    const dateKey = params.date || 'today';
    const key = `${method}:${dateKey}`;
    if (calCache.has(key)) return calCache.get(key);
    const data = await H.tryCall(method, params);
    if (data != null) calCache.set(key, data);
    return data;
  }

  Reminders.requestPermissionIfNeeded = async () => {
    if (!State.has('notifications.system')) return false;
    const status = await H.tryCall('notifications.checkPermissions');
    if (status?.granted) return true;
    const granted = await H.tryCall('notifications.requestPermissions');
    return !!granted?.granted;
  };

  /** Compute the next firing time today (or tomorrow if past). */
  function nextReminderDate(timeStr) {
    const [hhStr, mmStr] = (timeStr || '21:00').split(':');
    const hh = Math.max(0, Math.min(23, parseInt(hhStr, 10) || 21));
    const mm = Math.max(0, Math.min(59, parseInt(mmStr, 10) || 0));
    const d = new Date();
    d.setSeconds(0, 0);
    d.setHours(hh, mm, 0, 0);
    if (d.getTime() <= Date.now() + 30000) {
      d.setDate(d.getDate() + 1);
    }
    return d;
  }

  /** Parse "HH:MM" → minutes from midnight, or null. */
  function parseHM(str) {
    if (!str) return null;
    const [hhStr, mmStr] = String(str).split(':');
    const hh = parseInt(hhStr, 10);
    const mm = parseInt(mmStr, 10) || 0;
    if (Number.isNaN(hh)) return null;
    return hh * 60 + mm;
  }

  /** Try to get tzet (nightfall) time for "smart" scheduling. */
  async function getTzetTime() {
    if (!State.has('calendar.read')) return null;
    const data = await cachedCall('calendar.getDailyTimes');
    const mins = parseHM(data?.tzet);
    if (mins == null) return null;
    const d = new Date();
    d.setHours(Math.floor(mins / 60), (mins % 60) + 5, 0, 0); // 5 min buffer
    if (d.getTime() <= Date.now() + 30000) d.setDate(d.getDate() + 1);
    return d;
  }

  /**
   * Check whether `date` falls during Shabbat, using real shkia/tzet if available.
   * Falls back to a JS-only heuristic if calendar API unavailable.
   */
  async function isShabbatAt(date) {
    const day = date.getDay();
    if (day !== 5 && day !== 6) return false; // not Fri or Sat at all

    if (State.has('calendar.read')) {
      const times = await cachedCall('calendar.getDailyTimes', { date: H.todayISOFromDate(date) });
      const shkia = parseHM(times?.shkia || times?.shkiaaShavua);
      const tzet = parseHM(times?.tzet);
      const minutes = date.getHours() * 60 + date.getMinutes();
      if (day === 5 && shkia != null) return minutes >= (shkia - 18); // 18 min before shkia (plag)
      if (day === 6 && tzet != null) return minutes < (tzet + 5);
    }

    // Fallback heuristic — kept conservative so we don't *under*-defer
    const hour = date.getHours();
    if (day === 6) return hour < 21;
    if (day === 5) return hour >= 18;
    return false;
  }

  /** Check if the given Date falls on Yom Tov (uses calendar API for that specific date if supported). */
  async function isYomTovAt(date) {
    if (!State.has('calendar.read')) return false;
    const iso = H.todayISOFromDate(date);
    const data = await cachedCall('calendar.getJewishDate', { date: iso });
    if (!data) return false;
    return (data.holidays || []).some((h) => h.kind === 'yomTov');
  }

  Reminders.scheduleDaily = async () => {
    const s = State.settings.reminders || {};
    if (!s.enabled) return;
    if (!State.has('notifications.system')) return;

    const dueCount = Engine.buildTodayQueue(State.units).length;
    if (dueCount === 0) {
      await Reminders.cancelAll();
      return;
    }

    let fireAt = null;
    if (s.smartTimeAfterTzet) {
      fireAt = await getTzetTime();
    }
    if (!fireAt) fireAt = nextReminderDate(s.dailyAt);

    // Defer Shabbat / Yom Tov for the *fireAt* date specifically, with a safety cap.
    let guard = 0;
    while (guard < 8) {
      let pushed = false;
      if (s.respectShabbat && await isShabbatAt(fireAt)) {
        // Push to next day, then 20:30 (motzaei). Keep loop checking in case next day is also restricted.
        fireAt.setDate(fireAt.getDate() + 1);
        fireAt.setHours(20, 30, 0, 0);
        pushed = true;
      }
      if (s.respectYomTov && await isYomTovAt(fireAt)) {
        fireAt.setDate(fireAt.getDate() + 1);
        fireAt.setHours(20, 30, 0, 0);
        pushed = true;
      }
      if (!pushed) break;
      guard += 1;
    }

    // Cancel previous schedule(s) by id, then schedule fresh
    await Reminders.cancelAll();

    const id = 700100 + Math.floor(Date.now() / 1000) % 1000;
    const data = await H.tryCall('notifications.scheduleSystem', {
      title: 'שיטת המזומנים — חזרות יומיות',
      body: `${dueCount} חזרות ממתינות בתור היום.`,
      scheduledTime: fireAt.toISOString(),
      id,
    });
    if (data?.id != null) {
      const sched = await Store.loadScheduled();
      sched.daily = [{ id: data.id, at: fireAt.toISOString() }];
      await Store.saveScheduled(sched);
    }
  };

  /** Cancel only the reminders we scheduled — never call notifications.cancelAll. */
  Reminders.cancelAll = async () => {
    if (!State.has('notifications.system')) return;
    const sched = await Store.loadScheduled();
    const ids = [
      ...(sched.daily || []).map((x) => x.id),
      ...Object.values(sched.byUnit || {}).map((x) => x.id),
    ].filter((x) => x != null);
    for (const id of ids) {
      await H.tryCall('notifications.cancel', { id });
    }
    await Store.saveScheduled({ byUnit: {}, daily: [] });
  };

  /** Publish a tool.badge with due count (visible to Otzaria UI surfaces). */
  Reminders.publishToolBadge = async () => {
    if (!State.has('published_data.write')) return;
    const due = Engine.buildTodayQueue(State.units).length;
    if (due > 0) {
      await H.tryCall('publishedData.upsert', {
        type: 'tool.badge',
        scope: 'global',
        key: 'mezumanim:due',
        payload: { count: due, label: `${due} חזרות` },
      });
    } else {
      await H.tryCall('publishedData.remove', {
        type: 'tool.badge', scope: 'global', key: 'mezumanim:due',
      });
    }
  };

  /**
   * Publish projected upcoming reviews to Otzaria's calendar.
   *
   * Key constraints (host has a rate limit):
   *  - **One event per (unit, day)** — collapses 8× DRILL same-day into a single
   *    "8× שינון" entry. Drops ~90% of RPC volume for a Gur unit.
   *  - **14-day horizon** — long enough to be useful, short enough to fit budget.
   *  - **Only publish diffs** — if the event already exists with the same
   *    payload hash, skip the upsert.
   */
  Reminders.publishCalendarEvents = async () => {
    if (!State.has('published_data.write')) return;

    const today = H.todayISO();
    const horizon = H.addDays(today, 14);
    const published = await Store.loadPublished();
    const wanted = new Set();

    // ----- "Studied today" markers (ALWAYS published when permission exists).
    // For every day in the past 30 where the user logged at least one
    // non-skip review, publish a small ✓ event so the user sees in Otzaria's
    // own calendar which days they kept the streak. This runs independently
    // of `publishToCalendar` — that setting only controls future scheduling.
    const studiedDates = new Set();
    const horizonPast = H.addDays(today, -30);
    for (const u of State.units) {
      for (const ev of u.events || []) {
        if (!ev?.date) continue;
        if (ev.date < horizonPast || ev.date > today) continue;
        if (ev.rating === 'skip') continue;
        studiedDates.add(ev.date);
      }
    }
    for (const date of studiedDates) {
      const key = `mezumanim:studied:${date}`;
      wanted.add(key);
      const sig = 'studied'; // payload doesn't change once a day is marked
      if (published[key] === sig) continue;
      const start = new Date(date + 'T07:30:00');
      const ok = await H.tryCall('publishedData.upsert', {
        type: 'calendar.event',
        scope: 'global',
        key,
        payload: {
          title: '✓ למדתי היום',
          startsAt: start.toISOString(),
          source: 'שיטת המזומנים',
          importance: 'low',
          description: 'יום שבו ביצעת לפחות חזרה אחת בשיטת המזומנים.',
        },
      });
      if (ok !== null) published[key] = sig;
    }

    // ----- Future review projection (gated by `publishToCalendar`).
    // If disabled, we skip projecting but still preserve the studied
    // markers above — they're not "noise", they're achievements.
    if (!State.settings.publishToCalendar) {
      // Remove only the future-review keys; keep `studied:*` intact.
      for (const key of Object.keys(published)) {
        if (key.startsWith('mezumanim:review:') && !wanted.has(key)) {
          await H.tryCall('publishedData.remove', {
            type: 'calendar.event', scope: 'global', key,
          });
          delete published[key];
        }
      }
      await Store.savePublished(published);
      return;
    }

    // Project, then collapse to one entry per (unit, day).
    const projected = Engine.projectAllSchedules(State.units, State.settings, horizon);
    const dayBuckets = new Map(); // `${unitId}:${date}` → { unitId, date, phases, isShort }
    for (const ev of projected) {
      if (ev.date < today) continue;
      const k = `${ev.unitId}:${ev.date}`;
      if (!dayBuckets.has(k)) dayBuckets.set(k, { unitId: ev.unitId, date: ev.date, phases: {}, isShort: false });
      const b = dayBuckets.get(k);
      b.phases[ev.phase] = (b.phases[ev.phase] || 0) + 1;
      if (ev.isShort) b.isShort = true;
    }

    for (const b of dayBuckets.values()) {
      const u = State.units.find((x) => x.id === b.unitId);
      if (!u) continue;

      // Build a compact title like "ברכות ב — 8× שינון" or "ברכות ב — חזרה יומית"
      const phaseEntries = Object.entries(b.phases);
      const summary = phaseEntries
        .map(([p, n]) => (n > 1 ? `${n}× ` : '') + Engine.PHASE_LABELS[p])
        .join(' + ');
      const shortPrefix = b.isShort ? 'קצרה — ' : '';
      const sigHash = `${shortPrefix}${summary}|${u.title}`; // diff signature

      const key = `mezumanim:review:${b.unitId}:${b.date}`;
      wanted.add(key);
      if (published[key] === sigHash) continue; // unchanged → skip RPC

      const startDate = new Date(b.date + 'T08:00:00');
      const ok = await H.tryCall('publishedData.upsert', {
        type: 'calendar.event',
        scope: 'global',
        key,
        payload: {
          title: `${u.title} — ${shortPrefix}${summary}`,
          startsAt: startDate.toISOString(),
          source: 'שיטת המזומנים',
          importance: b.isShort ? 'low' : 'medium',
          description: `תוכנית המזומנים — ${shortPrefix}${summary}`,
        },
      });
      if (ok !== null) published[key] = sigHash;
    }

    // Remove stale entries (units changed phase, were reviewed, archived, etc.)
    for (const key of Object.keys(published)) {
      if (!wanted.has(key)) {
        await H.tryCall('publishedData.remove', {
          type: 'calendar.event', scope: 'global', key,
        });
        delete published[key];
      }
    }
    await Store.savePublished(published);
  };

  Reminders.unpublishAllCalendar = async () => {
    const published = await Store.loadPublished();
    for (const key of Object.keys(published)) {
      await H.tryCall('publishedData.remove', {
        type: 'calendar.event', scope: 'global', key,
      });
    }
    await Store.savePublished({});
  };

  /** Recompute everything (badge, schedule, calendar) after a change. */
  Reminders.refreshAll = async () => {
    await Reminders.publishToolBadge();
    await Reminders.scheduleDaily();
    await Reminders.publishCalendarEvents();
  };

  /**
   * Debounced background refresh — call this from UI handlers instead of
   * awaiting refreshAll(). Coalesces rapid changes (e.g. typing in editor →
   * autosave fires markChanged repeatedly → only one refresh runs).
   */
  let refreshTimer = null;
  let refreshing = false;
  let pendingAgain = false;
  Reminders.refreshSoon = () => {
    if (refreshing) { pendingAgain = true; return; }
    if (refreshTimer != null) return;
    // 1500ms gives the editor's autosave (300ms) time to settle so we don't
    // run a heavy refresh per keystroke. Coalesces typing bursts.
    refreshTimer = setTimeout(async () => {
      refreshTimer = null;
      refreshing = true;
      try {
        await Reminders.refreshAll();
      } catch (e) {
        console.warn('[MZ] refreshAll failed', e);
      } finally {
        refreshing = false;
        if (pendingAgain) {
          pendingAgain = false;
          Reminders.refreshSoon();
        }
      }
    }, 1500);
  };

  window.MZ.Reminders = Reminders;
})();
