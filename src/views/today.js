/* ============================================================
   views/today.js — Today queue + summary chips + suggestion banner
   ============================================================ */
window.MZ = window.MZ || {};
window.MZ.Views = window.MZ.Views || {};

(() => {
  const H = window.MZ.H;
  const State = window.MZ.State;
  const Engine = window.MZ.Engine;

  function renderToday(root) {
    root.innerHTML = '';
    const today = H.todayISO();
    const counts = Engine.bucketCounts(State.units, today);
    const queue = Engine.buildTodayQueue(State.units, today);

    // ---- Suggestion banner (if reader is open at a matching unit) ----
    if (State.currentReaderRef && State.settings.showSuggestionBanner) {
      const match = findMatchForLocation(State.currentReaderRef);
      if (match && Engine.isDueToday(match, today)) {
        root.appendChild(buildSuggestionBanner(match));
      }
    }

    // ---- Summary chips ----
    const learnish = (counts.learn || 0) + (counts.drill || 0) + (counts.new || 0);
    const strip = H.el('div', { class: 'summary-strip' },
      chip(counts.daily || 0, 'יומיות'),
      chip(counts.weekly || 0, 'שבועיות'),
      chip(counts.monthly || 0, 'חודשיות'),
      chip(learnish, 'לימוד/שינון'),
    );
    root.appendChild(strip);

    // ---- Section header ----
    const head = H.el('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' } },
      H.el('div', { class: 'section-title', style: { margin: 0, flex: '1' } }, `תור היום (${queue.length})`),
      queue.length > 0
        ? H.el('button', {
            class: 'btn primary small',
            onclick: () => window.MZ.Views.Review.startRound(queue.map((u) => u.id)),
          }, 'התחל סיבוב')
        : null,
    );
    root.appendChild(head);

    // ---- Empty state ----
    if (queue.length === 0) {
      root.appendChild(buildEmpty());
    } else {
      for (const u of queue) {
        root.appendChild(unitCard(u));
      }
    }

    // ---- Overdue hint ----
    if (counts.overdue) {
      root.appendChild(H.el('div', { class: 'hint' }, `שים לב: ${counts.overdue} יחידות שהחזרה עליהן באיחור.`));
    }

    // ---- FAB ----
    const fab = H.el('button', {
      class: 'fab',
      title: 'הוסף יחידה',
      'aria-label': 'הוסף יחידה',
      html: H.iconSvg('add'),
      onclick: () => window.MZ.Views.UnitEditor.open(null),
    });
    root.appendChild(fab);
  }

  function chip(num, lbl) {
    return H.el('div', { class: 'chip' },
      H.el('div', { class: 'chip-num' }, String(num)),
      H.el('div', { class: 'chip-lbl' }, lbl),
    );
  }

  function buildEmpty() {
    return H.el('div', { class: 'queue-empty' },
      H.el('div', { class: 'ico', html: H.iconSvg('checkmark', { size: 28 }) }),
      H.el('h4', {}, 'הכול מסודר להיום'),
      H.el('div', {}, 'אין יחידות לחזור עליהן עכשיו.'),
      H.el('div', { class: 'actions' },
        H.el('button', {
          class: 'btn primary small',
          onclick: () => window.MZ.Views.UnitEditor.open(null),
        }, '+ הוסף יחידה'),
        H.el('button', {
          class: 'btn ghost small',
          onclick: () => window.MZ.App.go('plans'),
        }, 'בחר תוכנית'),
      ),
    );
  }

  function unitCard(u) {
    const today = H.todayISO();
    const overdue = Engine.isOverdue(u, today);
    const isShort = Engine.isShortReview(u, today, State.settings);
    const violates24h = Engine.violates24HourRule(u, State.settings);
    const refTxt = u.source?.book
      ? u.source.book + (u.source.ref ? ' · ' + u.source.ref : '')
      : '';
    const dueText = u.nextDue ? 'חזרה: ' + H.formatDueShort(u.nextDue) : '';
    const canReview = Engine.isActionable(u);
    const actionLabel = u.phase === Engine.Phases.NEW
      ? (canReview ? 'התחל' : 'כתוב סיכום')
      : (isShort ? 'קצרה' : 'חזור');
    const actionFn = canReview
      ? () => window.MZ.Views.Review.start(u.id)
      : () => window.MZ.Views.UnitEditor.open(u.id);

    const card = H.el('div', { class: 'unit-card' + (isShort ? ' is-short' : '') },
      H.el('div', { class: 'uc-body' },
        H.el('div', { class: 'uc-title' }, u.title),
        H.el('div', { class: 'uc-meta' },
          H.el('span', { class: 'badge phase-' + u.phase }, Engine.PHASE_LABELS[u.phase]),
          isShort ? H.el('span', { class: 'badge short', html: H.iconSvg('moon') + 'קצרה (יום ראשון)' }) : null,
          violates24h ? H.el('span', { class: 'badge overdue', html: H.iconSvg('warning') + 'מעל 24 שעות' }) : null,
          overdue ? H.el('span', { class: 'badge overdue' }, 'איחור') : null,
          refTxt ? H.el('span', {}, refTxt) : null,
          dueText ? H.el('span', {}, dueText) : null,
          H.el('span', {}, `סה״כ ${u.stats?.totalReps || 0}`),
        ),
      ),
      H.el('button', { class: 'btn primary small', onclick: actionFn }, actionLabel),
      H.el('button', {
        class: 'icon-btn',
        title: 'ערוך',
        'aria-label': 'ערוך',
        html: H.iconSvg('edit'),
        onclick: () => window.MZ.Views.UnitEditor.open(u.id),
      }),
    );
    return card;
  }

  function findMatchForLocation(loc) {
    if (!loc?.currentBookId) return null;
    const sameBook = State.units.filter((u) =>
      u.phase !== Engine.Phases.ARCHIVED &&
      (u.source?.book || '') === loc.currentBookId);
    if (sameBook.length === 0) return null;
    // Prefer an exact ref match
    if (loc.currentRef) {
      const exact = sameBook.find((u) => u.source?.ref === loc.currentRef);
      if (exact) return exact;
    }
    // Then prefer units without a ref (whole-book units)
    return sameBook.find((u) => !u.source?.ref) || null;
  }

  function buildSuggestionBanner(unit) {
    return H.el('div', { class: 'suggestion-banner' },
      H.el('div', { class: 'mz-icon-wrap', html: H.iconSvg('book', { size: 24 }) }),
      H.el('div', { class: 'grow' },
        H.el('b', {}, 'נמצא קישור: '),
        H.el('span', {}, `אתה קורא את "${unit.title}" — יש לה חזרה ממתינה.`),
      ),
      H.el('button', {
        class: 'btn small',
        onclick: () => window.MZ.Views.Review.start(unit.id),
      }, 'חזור עכשיו'),
    );
  }

  window.MZ.Views.Today = { render: renderToday };
})();
