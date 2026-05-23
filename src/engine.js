/* ============================================================
   engine.js — state machine, phase transitions, queue, stats
   Pure functions. No Otzaria deps, no DOM.
   ============================================================ */
window.MZ = window.MZ || {};

(() => {
  const H = window.MZ.H;

  const Phases = Object.freeze({
    NEW: 'new',
    LEARN: 'learn',
    DRILL: 'drill',
    DAILY: 'daily',
    WEEKLY: 'weekly',
    MONTHLY: 'monthly',
    ARCHIVED: 'archived',
  });

  const PHASE_ORDER = [
    Phases.NEW, Phases.LEARN, Phases.DRILL,
    Phases.DAILY, Phases.WEEKLY, Phases.MONTHLY,
  ];

  const PHASE_LABELS = {
    [Phases.NEW]: 'חדש',
    [Phases.LEARN]: 'לימוד',
    [Phases.DRILL]: 'שינון',
    [Phases.DAILY]: 'יומי',
    [Phases.WEEKLY]: 'שבועי',
    [Phases.MONTHLY]: 'חודשי',
    [Phases.ARCHIVED]: 'בארכיון',
  };

  const PHASE_DESCRIPTIONS = {
    [Phases.NEW]: 'יחידה שעוד לא התחילו אותה.',
    [Phases.LEARN]: '4 למידות עיוניות מפוזרות (יום־יומיים בין למידה ללמידה).',
    [Phases.DRILL]: '8 שינונים צמודים על הסיכום.',
    [Phases.DAILY]: '7 חזרות יומיות רצופות.',
    [Phases.WEEKLY]: 'חזרה אחת בשבוע.',
    [Phases.MONTHLY]: 'חזרה אחת בחודש — "מזומן".',
    [Phases.ARCHIVED]: 'יחידות בארכיון אינן מופיעות בתור.',
  };

  const DEFAULT_TARGETS = { learn: 4, drill: 8, daily: 5, weekly: 4 };
  const DEFAULT_SPACING = { learn: 1, drill: 0, daily: 1, weekly: 7, monthly: 30 };

  const targetFor = (phase, settings) =>
    ({ ...DEFAULT_TARGETS, ...(settings?.phaseTargets || {}) })[phase] ?? null;
  const spacingFor = (phase, settings) =>
    ({ ...DEFAULT_SPACING, ...(settings?.spacing || {}) })[phase] ?? 1;

  /**
   * Build the set of weekday numbers (0=Sun..6=Sat) the user wants to skip
   * when scheduling reviews. Currently driven by `skipShabbat` and `skipFriday`
   * settings; could later be replaced with a free `skipDays` array.
   */
  function skipDaysFromSettings(settings) {
    const s = new Set();
    if (settings?.skipShabbat) s.add(6);
    if (settings?.skipFriday) s.add(5);
    return s;
  }

  /** Returns a date-adder respecting the user's day-skip preferences. */
  function dateAdder(settings) {
    const skip = skipDaysFromSettings(settings);
    if (skip.size === 0) return H.addDays;
    return (iso, n) => H.addDaysSkipping(iso, n, skip);
  }

  /**
   * "חזרה קצרה ביום ראשון" — per the 4-8-5 method: a DAILY review that lands
   * on Sunday (יום ראשון) is treated as a short review, not a full one.
   * Returns true only when the unit is in the DAILY phase and the date is Sunday.
   */
  function isShortReview(unit, dateISO, settings) {
    if (!settings?.shortReviewOnSunday) return false;
    if (!unit || unit.phase !== Phases.DAILY) return false;
    if (!dateISO) return false;
    return new Date(dateISO + 'T00:00:00').getDay() === 0; // JS: 0 = Sunday
  }

  /**
   * "כלל 24 השעות" — ה־PDF המקורי מציין שחזרה בפאזת DAILY שמתעכבת מעבר
   * ל־24 שעה מהקודמת דורשת פיצוי. החזרת true כאן רק כשהמשתמש הפעיל את
   * הכלל, היחידה ב־DAILY, ועברו >24 שעות מהאירוע האחרון.
   */
  function violates24HourRule(unit, settings, nowMs = Date.now()) {
    if (!settings?.enforce24HourRule) return false;
    if (!unit || unit.phase !== Phases.DAILY) return false;
    const last = unit.stats?.lastReviewedAt;
    if (!last) return false; // never reviewed → no violation yet
    const lastMs = new Date(last + 'T00:00:00').getTime();
    if (!Number.isFinite(lastMs)) return false;
    // Allow a slight grace (28h) so a 21:00 → 22:00 next day still counts as on-time
    return (nowMs - lastMs) > (28 * 60 * 60 * 1000);
  }

  // ---------- Unit factory ----------
  /**
   * @param {object} opts
   * @param {string} opts.title
   * @param {string} [opts.book]
   * @param {string} [opts.ref]
   * @param {string[]} [opts.tags]
   * @param {string} [opts.summary]
   * @param {string} [opts.phase]        Optional starting phase (default NEW). For "אני אוחז באמצע".
   * @param {number} [opts.phaseStep]    Optional starting step within phase.
   * @param {string} [opts.nextDue]      Optional explicit nextDue ISO date.
   * @param {object} [opts.settings]     For skipShabbat handling on the default nextDue.
   */
  function createUnit({ title, book = '', ref = '', tags = [], summary = '', phase, phaseStep, nextDue, settings }) {
    const id = 'u_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
    const today = H.todayISO();
    // If today is a skipped day (Shabbat / Friday per settings), push the
    // initial nextDue to the next allowed day. addDaysSkipping handles both
    // the "not skipped" and "skipped, nudge forward" cases in one call.
    const skipSet = skipDaysFromSettings(settings);
    const defaultDue = H.addDaysSkipping(today, 0, skipSet);
    const resolvedPhase = PHASE_ORDER.includes(phase) || phase === Phases.ARCHIVED ? phase : Phases.NEW;
    const resolvedStep = Number.isFinite(phaseStep) ? Math.max(0, phaseStep) : 0;
    return {
      id,
      title: title || 'יחידה ללא שם',
      source: { book, ref },
      tags: Array.isArray(tags) ? tags : [],
      summary,
      createdAt: today,
      updatedAt: today,
      phase: resolvedPhase,
      phaseStep: resolvedStep,
      nextDue: nextDue || defaultDue,
      events: [],
      stats: { totalReps: 0, totalSeconds: 0, lastReviewedAt: null, forgotCount: 0 },
    };
  }

  // ---------- Queue + buckets ----------
  function isDueToday(unit, today = H.todayISO()) {
    if (!unit || unit.phase === Phases.ARCHIVED) return false;
    if (!unit.nextDue) return true;
    return unit.nextDue <= today;
  }

  function isOverdue(unit, today = H.todayISO()) {
    if (!unit?.nextDue || unit.phase === Phases.ARCHIVED) return false;
    return unit.nextDue < today;
  }

  /** Whether a unit is "actionable" (can be reviewed). New units without summary need editing first. */
  function isActionable(unit) {
    if (!unit) return false;
    if (unit.phase === Phases.ARCHIVED) return false;
    if (unit.phase === Phases.NEW && !(unit.summary || '').trim()) return false;
    return true;
  }

  function buildTodayQueue(units, today = H.todayISO()) {
    const items = units.filter((u) => isDueToday(u, today));
    // Priority: overdue first, then DAILY > DRILL > LEARN > WEEKLY > MONTHLY > NEW
    const priority = {
      [Phases.DAILY]: 1, [Phases.DRILL]: 2, [Phases.LEARN]: 3,
      [Phases.WEEKLY]: 4, [Phases.MONTHLY]: 5, [Phases.NEW]: 9,
    };
    return items.sort((a, b) => {
      const aOver = isOverdue(a, today) ? 0 : 1;
      const bOver = isOverdue(b, today) ? 0 : 1;
      if (aOver !== bOver) return aOver - bOver;
      const ap = priority[a.phase] ?? 99;
      const bp = priority[b.phase] ?? 99;
      if (ap !== bp) return ap - bp;
      return (a.nextDue || '').localeCompare(b.nextDue || '');
    });
  }

  function bucketCounts(units, today = H.todayISO()) {
    const b = { daily: 0, weekly: 0, monthly: 0, learn: 0, drill: 0, new: 0, total: 0, overdue: 0 };
    for (const u of units) {
      if (u.phase === Phases.ARCHIVED) continue;
      if (!isDueToday(u, today)) continue;
      b[u.phase] = (b[u.phase] || 0) + 1;
      b.total += 1;
      if (isOverdue(u, today)) b.overdue += 1;
    }
    return b;
  }

  /** Returns units due on a specific future ISO date. */
  function countDueOnDate(units, iso) {
    return units.filter((u) => u.phase !== Phases.ARCHIVED && u.nextDue && u.nextDue === iso).length;
  }

  // ---------- Phase transitions ----------
  function advancePhase(unit) {
    const idx = PHASE_ORDER.indexOf(unit.phase);
    if (idx < 0) return { ...unit, phase: Phases.LEARN, phaseStep: 0 };
    if (idx >= PHASE_ORDER.length - 1) return unit;
    return { ...unit, phase: PHASE_ORDER[idx + 1], phaseStep: 0 };
  }

  function regressPhase(unit) {
    const idx = PHASE_ORDER.indexOf(unit.phase);
    if (idx <= 1) return { ...unit, phase: Phases.LEARN, phaseStep: 0 };
    return { ...unit, phase: PHASE_ORDER[idx - 1], phaseStep: 0 };
  }

  function manualSetPhase(unit, phase, opts = {}) {
    if (!PHASE_ORDER.includes(phase) && phase !== Phases.ARCHIVED) return unit;
    const today = H.todayISO();
    const settings = opts.settings || {};
    const skipSet = skipDaysFromSettings(settings);
    const due = H.addDaysSkipping(today, 0, skipSet);
    return {
      ...unit,
      phase,
      phaseStep: Number.isFinite(opts.phaseStep) ? Math.max(0, opts.phaseStep) : 0,
      nextDue: phase === Phases.ARCHIVED ? null : due,
      updatedAt: today,
    };
  }

  // ---------- Review ----------
  /**
   * @param {object} unit
   * @param {'ok'|'hard'|'forgot'|'skip'} rating
   * @param {object} ctx { settings, elapsedSeconds }
   * @returns {object} updated unit
   */
  function applyReview(unit, rating, ctx = {}) {
    const settings = ctx.settings || {};
    const elapsed = Math.max(0, Math.round(ctx.elapsedSeconds || 0));
    // `asOfDate` lets the projector simulate future reviews from a date other than today
    // (without it, `H.addDays(today, N)` would always anchor to the real current date).
    const today = ctx.asOfDate || H.todayISO();
    const addD = dateAdder(settings);

    let u = {
      ...unit,
      events: [
        ...(unit.events || []),
        { date: today, rating, seconds: elapsed },
      ].slice(-300),
      updatedAt: today,
    };

    if (rating === 'skip') {
      u.nextDue = addD(today, 1);
      return u;
    }

    u.stats = {
      totalReps: (u.stats?.totalReps || 0) + 1,
      totalSeconds: (u.stats?.totalSeconds || 0) + elapsed,
      lastReviewedAt: today,
      forgotCount: (u.stats?.forgotCount || 0) + (rating === 'forgot' ? 1 : 0),
    };

    if (rating === 'forgot') {
      // Spec (תחקיר ח״ג): on "שכחתי", drop one phase back AND add 3 extra
      // dailies before re-promotion. Implemented by using a negative phaseStep
      // when landing in DAILY — it'll take 3 extra reps to reach the target.
      u = regressPhase(u);
      if (u.phase === Phases.DAILY) u.phaseStep = -3;
      u.nextDue = today;
      return u;
    }

    // 'ok' / 'hard'
    if (u.phase === Phases.NEW) {
      u = advancePhase(u); // → LEARN
      u.phaseStep = 1;
      u.nextDue = addD(today, spacingFor(Phases.LEARN, settings));
      return u;
    }

    if (u.phase === Phases.LEARN) {
      u.phaseStep += 1;
      if (u.phaseStep >= targetFor('learn', settings)) {
        u = advancePhase(u); // → DRILL
        u.nextDue = today;
      } else {
        const gap = rating === 'hard' ? 1 : spacingFor(Phases.LEARN, settings);
        u.nextDue = addD(today, gap);
      }
      return u;
    }

    if (u.phase === Phases.DRILL) {
      u.phaseStep += 1;
      if (u.phaseStep >= targetFor('drill', settings)) {
        u = advancePhase(u); // → DAILY
        u.nextDue = addD(today, 1);
      } else {
        u.nextDue = today; // drill is same-day
      }
      return u;
    }

    if (u.phase === Phases.DAILY) {
      u.phaseStep += 1;
      if (u.phaseStep >= targetFor('daily', settings)) {
        u = advancePhase(u); // → WEEKLY
        u.nextDue = addD(today, spacingFor(Phases.WEEKLY, settings));
      } else {
        u.nextDue = addD(today, rating === 'hard' ? 1 : spacingFor(Phases.DAILY, settings));
      }
      return u;
    }

    if (u.phase === Phases.WEEKLY) {
      u.phaseStep += 1;
      if (u.phaseStep >= targetFor('weekly', settings)) {
        u = advancePhase(u); // → MONTHLY
        u.nextDue = addD(today, spacingFor(Phases.MONTHLY, settings));
      } else {
        u.nextDue = addD(today, rating === 'hard' ? 4 : spacingFor(Phases.WEEKLY, settings));
      }
      return u;
    }

    if (u.phase === Phases.MONTHLY) {
      const gap = rating === 'hard' ? 14 : spacingFor(Phases.MONTHLY, settings);
      u.nextDue = addD(today, gap);
      return u;
    }

    return u;
  }

  // ---------- Schedule projection ----------
  /**
   * Project the "happy-path" future schedule for a single unit:
   * simulate `applyReview(u, 'ok', ...)` repeatedly until `nextDue` exceeds
   * `horizonIso` (or we hit the safety cap). Returns an array of
   * `{ date, phase, phaseStep }` — one per projected review.
   *
   * Note: returns the projection only — does NOT mutate the input unit
   * and does NOT touch storage.
   */
  function projectSchedule(unit, settings, horizonIso, opts = {}) {
    const maxSteps = opts.maxSteps || 200;
    const out = [];
    if (!unit || unit.phase === Phases.ARCHIVED) return out;
    let u = JSON.parse(JSON.stringify(unit));
    let safety = 0;
    while (safety++ < maxSteps) {
      if (!u.nextDue) break;
      if (u.nextDue > horizonIso) break;
      out.push({
        date: u.nextDue,
        phase: u.phase,
        phaseStep: u.phaseStep,
        isShort: isShortReview(u, u.nextDue, settings),
      });
      const prev = u;
      u = applyReview(u, 'ok', { settings, elapsedSeconds: 0, asOfDate: u.nextDue });
      if (u.nextDue === prev.nextDue && u.phase === prev.phase && u.phaseStep === prev.phaseStep) break;
    }
    return out;
  }

  /** Project across many units, returning a flat array sorted by date. */
  function projectAllSchedules(units, settings, horizonIso) {
    const all = [];
    for (const u of units) {
      const events = projectSchedule(u, settings, horizonIso);
      for (const ev of events) all.push({ unitId: u.id, ...ev });
    }
    all.sort((a, b) => a.date.localeCompare(b.date));
    return all;
  }

  /** Count *projected* reviews on a specific date. */
  function countProjectedOnDate(units, settings, iso) {
    return projectAllSchedules(units, settings, iso).filter((e) => e.date === iso).length;
  }

  // ---------- Stats ----------
  /**
   * Estimate the user's learning pace and the implied years-to-Shas.
   * Total Shas: ~2,711 pages. PDF benchmark: ~12 years at the recommended pace.
   *  - Looks at the earliest createdAt across non-archived units to size the timeframe.
   *  - Counts units that have left NEW (i.e. actually started).
   * Returns null when there isn't enough data to give a meaningful number.
   */
  function computePace(units, today = H.todayISO()) {
    const active = units.filter((u) => u.phase !== Phases.ARCHIVED);
    if (active.length === 0) return null;
    const startDates = active.map((u) => u.createdAt).filter(Boolean).sort();
    if (startDates.length === 0) return null;
    const start = new Date(startDates[0] + 'T00:00:00').getTime();
    const now = new Date(today + 'T00:00:00').getTime();
    const days = Math.max(1, (now - start) / (24 * 60 * 60 * 1000));
    if (days < 7) return null; // too short to be meaningful
    const moved = active.filter((u) => u.phase !== Phases.NEW).length;
    if (moved === 0) return null;
    const unitsPerWeek = (moved / days) * 7;
    const SHAS_PAGES = 2711;
    const yearsToShas = unitsPerWeek > 0 ? (SHAS_PAGES / unitsPerWeek) / 52 : null;
    return {
      unitsPerWeek: Math.round(unitsPerWeek * 100) / 100,
      yearsToShas: yearsToShas ? Math.round(yearsToShas * 10) / 10 : null,
      sinceDays: Math.round(days),
      pagesDone: moved,
    };
  }

  function computeStats(units, today = H.todayISO()) {
    const active = units.filter((u) => u.phase !== Phases.ARCHIVED);
    const totalReps = active.reduce((s, u) => s + (u.stats?.totalReps || 0), 0);
    const totalSeconds = active.reduce((s, u) => s + (u.stats?.totalSeconds || 0), 0);
    const phaseDist = { new: 0, learn: 0, drill: 0, daily: 0, weekly: 0, monthly: 0 };
    for (const u of active) phaseDist[u.phase] = (phaseDist[u.phase] || 0) + 1;

    const known = phaseDist.weekly + phaseDist.monthly;
    const knownPct = active.length ? Math.round((known / active.length) * 100) : 0;

    const dueToday = active.filter((u) => isDueToday(u, today)).length;
    const overdue = active.filter((u) => isOverdue(u, today)).length;

    // 90-day heatmap: count reps per date
    const heatmap = {};
    for (const u of active) {
      for (const ev of u.events || []) {
        if (ev.rating === 'skip') continue;
        heatmap[ev.date] = (heatmap[ev.date] || 0) + 1;
      }
    }

    return {
      activeCount: active.length,
      archivedCount: units.length - active.length,
      phaseDist,
      totalReps,
      totalSeconds,
      knownPct,
      dueToday,
      overdue,
      heatmap,
    };
  }

  // ---------- Streak ----------
  function updateStreak(streak, today = H.todayISO()) {
    streak = streak || { current: 0, longest: 0, lastReviewDate: null };
    if (streak.lastReviewDate === today) return streak;
    if (!streak.lastReviewDate) {
      return { current: 1, longest: Math.max(1, streak.longest || 0), lastReviewDate: today };
    }
    const gap = H.daysBetween(streak.lastReviewDate, today);
    if (gap === 1) {
      const current = (streak.current || 0) + 1;
      return { current, longest: Math.max(current, streak.longest || 0), lastReviewDate: today };
    }
    if (gap === 0) return streak;
    // streak broken
    return { current: 1, longest: Math.max(1, streak.longest || 0), lastReviewDate: today };
  }

  // ---------- Method templates ----------
  // Only the Or Olam template is built-in. Users can create their own
  // custom templates in Plans; those are stored in settings.customTemplates.
  const METHOD_TEMPLATES = [
    {
      id: 'or-olam',
      name: 'אור עולם — שבועי קבוע',
      description: 'דף בשבוע. א׳–ד׳ למידות, ה׳ סיכום + שינונים, ו׳–שבת חזרות.',
      phaseTargets: { learn: 4, drill: 8, daily: 5, weekly: 4 },
      spacing: { learn: 1, drill: 0, daily: 1, weekly: 7, monthly: 30 },
      builtIn: true,
    },
  ];

  /** Return all available templates: built-in + the user's custom ones. */
  function allTemplates(settings) {
    const custom = Array.isArray(settings?.customTemplates) ? settings.customTemplates : [];
    return [...METHOD_TEMPLATES, ...custom];
  }

  /** Look up a template by id across built-in + custom. */
  function findTemplate(id, settings) {
    return allTemplates(settings).find((t) => t.id === id) || METHOD_TEMPLATES[0];
  }

  /** Validate + normalize an incoming custom template (e.g. on import). */
  function normalizeTemplate(t) {
    if (!t || typeof t !== 'object') return null;
    const phaseTargets = {
      learn: clampInt(t.phaseTargets?.learn, 1, 50, 4),
      drill: clampInt(t.phaseTargets?.drill, 1, 50, 8),
      daily: clampInt(t.phaseTargets?.daily, 1, 30, 5),
      weekly: clampInt(t.phaseTargets?.weekly, 1, 30, 4),
    };
    const spacing = {
      learn: clampInt(t.spacing?.learn, 0, 14, 1),
      drill: 0,
      daily: clampInt(t.spacing?.daily, 1, 14, 1),
      weekly: clampInt(t.spacing?.weekly, 1, 30, 7),
      monthly: clampInt(t.spacing?.monthly, 7, 120, 30),
    };
    return {
      id: typeof t.id === 'string' && t.id ? t.id : 'custom_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: String(t.name || 'תבנית ללא שם').slice(0, 80),
      description: String(t.description || '').slice(0, 240),
      phaseTargets,
      spacing,
      builtIn: false,
    };
  }
  function clampInt(v, min, max, fallback) {
    const n = parseInt(v, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  // ---------- Export ----------
  window.MZ.Engine = {
    Phases, PHASE_ORDER, PHASE_LABELS, PHASE_DESCRIPTIONS,
    DEFAULT_TARGETS, DEFAULT_SPACING,
    METHOD_TEMPLATES,
    allTemplates, findTemplate, normalizeTemplate,
    createUnit, isDueToday, isOverdue, isActionable, isShortReview, violates24HourRule,
    buildTodayQueue, bucketCounts, countDueOnDate,
    projectSchedule, projectAllSchedules, countProjectedOnDate,
    advancePhase, regressPhase, manualSetPhase, applyReview,
    computeStats, computePace, updateStreak,
  };
})();
