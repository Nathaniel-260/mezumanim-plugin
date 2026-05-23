/* ============================================================
   views/upcoming.js — next 14 days view with counts per day
   ============================================================ */
window.MZ = window.MZ || {};
window.MZ.Views = window.MZ.Views || {};

(() => {
  const H = window.MZ.H;
  const State = window.MZ.State;
  const Engine = window.MZ.Engine;

  let selectedDate = H.todayISO();
  const HORIZON_DAYS = 30;

  function renderUpcoming(root) {
    root.innerHTML = '';
    selectedDate = H.todayISO();

    const today = H.todayISO();
    const horizon = H.addDays(today, HORIZON_DAYS);
    // Project the full happy-path schedule once and group by date.
    // This shows the *plan* (4 LEARN + 8 DRILL + 7 DAILY + …) — not just
    // the single next nextDue, which was misleading the user.
    const projected = Engine.projectAllSchedules(State.units, State.settings, horizon);
    const byDate = new Map(); // iso → [{unitId, phase, phaseStep}]
    for (const ev of projected) {
      if (ev.date < today) continue;
      if (!byDate.has(ev.date)) byDate.set(ev.date, []);
      byDate.get(ev.date).push(ev);
    }
    const countOn = (iso) => (byDate.get(iso) || []).length;

    root.appendChild(H.el('div', { class: 'section-title' }, `התוכנית — ${HORIZON_DAYS} ימים הבאים (צפי לפי "ידעתי")`));

    const weekStrip = H.el('div', { class: 'week-strip' });
    const dayList = H.el('div', { id: 'dayList' });

    const allDates = [];
    for (let i = 0; i < HORIZON_DAYS; i++) {
      allDates.push(H.addDays(today, i));
    }

    function paintStrip() {
      weekStrip.innerHTML = '';
      for (let i = 0; i < 7; i++) {
        const iso = allDates[i];
        const d = new Date(iso + 'T00:00:00');
        const count = countOn(iso);
        const dayNames = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];
        const cell = H.el('button', {
          class: 'week-day' + (iso === selectedDate ? ' active' : '') + (iso === today ? ' today' : ''),
          onclick: () => { selectedDate = iso; paintStrip(); paintList(); },
        },
          H.el('div', { class: 'wd-name' }, dayNames[d.getDay()]),
          H.el('div', { class: 'wd-date' }, String(d.getDate())),
          H.el('div', { class: 'wd-count' }, String(count)),
        );
        weekStrip.appendChild(cell);
      }
    }

    function paintList() {
      dayList.innerHTML = '';
      const events = byDate.get(selectedDate) || [];
      const d = new Date(selectedDate + 'T00:00:00');
      const dateLabel = d.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
      dayList.appendChild(H.el('div', { class: 'section-title' }, dateLabel + ` (${events.length} חזרות)`));
      if (events.length === 0) {
        dayList.appendChild(H.el('div', { class: 'queue-empty' },
          H.el('div', { class: 'ico', html: H.iconSvg('checkmark', { size: 28 }) }),
          H.el('div', {}, 'אין חזרות מתוזמנות ליום זה.'),
        ));
        return;
      }
      // Group by unit for readability (same-day DRILL = 8 reps on one unit)
      const byUnit = new Map();
      for (const ev of events) {
        if (!byUnit.has(ev.unitId)) byUnit.set(ev.unitId, []);
        byUnit.get(ev.unitId).push(ev);
      }
      for (const [unitId, evs] of byUnit) {
        const u = State.units.find((x) => x.id === unitId);
        if (!u) continue;
        dayList.appendChild(buildRow(u, evs));
      }
    }

    function buildRow(u, evs) {
      const phaseGroups = {};
      for (const ev of evs) phaseGroups[ev.phase] = (phaseGroups[ev.phase] || 0) + 1;
      const phaseBadges = Object.entries(phaseGroups).map(([p, n]) =>
        H.el('span', { class: 'badge phase-' + p },
          (n > 1 ? `${n}× ` : '') + Engine.PHASE_LABELS[p]),
      );
      const hasShort = evs.some((ev) => ev.isShort);
      return H.el('div', { class: 'unit-card' + (hasShort ? ' is-short' : '') },
        H.el('div', { class: 'uc-body' },
          H.el('div', { class: 'uc-title' }, u.title),
          H.el('div', { class: 'uc-meta' },
            ...phaseBadges,
            hasShort ? H.el('span', { class: 'badge short', html: H.iconSvg('moon') + 'קצרה' }) : null,
            u.source?.book ? H.el('span', {}, u.source.book + (u.source.ref ? ' · ' + u.source.ref : '')) : null,
          ),
        ),
        H.el('button', {
          class: 'btn ghost small',
          onclick: () => window.MZ.Views.UnitEditor.open(u.id),
        }, 'ערוך'),
      );
    }

    root.appendChild(weekStrip);
    root.appendChild(dayList);

    // Beyond 7 days summary
    const future = H.el('div', { style: { marginTop: '18px' } });
    future.appendChild(H.el('div', { class: 'section-title' }, `ימים 8–${HORIZON_DAYS}`));
    let totalFuture = 0;
    for (let i = 7; i < HORIZON_DAYS; i++) {
      const iso = allDates[i];
      const count = countOn(iso);
      totalFuture += count;
      const d = new Date(iso + 'T00:00:00');
      const label = d.toLocaleDateString('he-IL', { weekday: 'short', day: 'numeric', month: 'short' });
      future.appendChild(H.el('div', {
        class: 'set-row',
        style: { cursor: count > 0 ? 'pointer' : 'default' },
        onclick: count > 0 ? () => { selectedDate = iso; paintStrip(); paintList(); window.scrollTo({ top: 0 }); } : null,
      },
        H.el('span', { class: 'lbl' }, label),
        H.el('span', { class: 'badge' + (count === 0 ? ' ghost' : '') }, String(count) + ' חזרות'),
      ));
    }
    if (totalFuture === 0) {
      future.appendChild(H.el('div', { class: 'hint' }, 'אין חזרות מתוזמנות לימים אלה.'));
    }
    root.appendChild(future);

    // Hint about the projection's assumptions
    root.appendChild(H.el('div', { class: 'hint', style: { marginTop: '14px' } },
      'הצפי מבוסס על "המסלול האידיאלי" — בהנחה שתסמן "ידעתי" בכל החזרות. סימון "שכחתי" יוסיף חזרות יומיות ויאריך את הלוח.',
    ));

    paintStrip();
    paintList();
  }

  window.MZ.Views.Upcoming = { render: renderUpcoming };
})();
