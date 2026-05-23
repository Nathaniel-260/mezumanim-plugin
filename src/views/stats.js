/* ============================================================
   views/stats.js — statistics, phase distribution, heatmap
   ============================================================ */
window.MZ = window.MZ || {};
window.MZ.Views = window.MZ.Views || {};

(() => {
  const H = window.MZ.H;
  const State = window.MZ.State;
  const Engine = window.MZ.Engine;

  function renderStats(root) {
    root.innerHTML = '';
    const s = Engine.computeStats(State.units);
    const pace = Engine.computePace(State.units);

    // ----- Pace card (top) -----
    if (pace) {
      const benchmarkYears = 12;
      const onTrack = pace.yearsToShas != null && pace.yearsToShas <= benchmarkYears * 1.2;
      const paceCard = H.el('div', { class: 'pace-card' + (onTrack ? ' on-track' : ' behind') },
        H.el('div', { class: 'pace-headline' },
          H.el('b', {}, `${pace.unitsPerWeek} דף/שבוע`),
          H.el('span', {}, ` · בקצב הזה הש"ס תוך `),
          H.el('b', {}, pace.yearsToShas != null ? `כ-${pace.yearsToShas} שנים` : '—'),
        ),
        H.el('div', { class: 'pace-sub' },
          `${pace.pagesDone} דפים פעילים · ${pace.sinceDays} ימים מאז התחלה · יעד לפי השיטה: כ-12 שנים לש"ס`,
        ),
      );
      root.appendChild(paceCard);
    }

    const grid = H.el('div', { class: 'stats-grid' });
    grid.append(
      statCard(State.streak.current, 'רצף נוכחי (ימים)'),
      statCard(State.streak.longest, 'רצף שיא'),
      statCard(s.activeCount, 'יחידות פעילות'),
      statCard(s.knownPct + '%', 'מזומן (שבועי+חודשי)'),
      statCard(s.totalReps, 'סה״כ חזרות'),
      statCard(H.formatTotalTime(s.totalSeconds), 'סה״כ זמן חזרה'),
      statCard(s.dueToday, 'לחזרה היום'),
      statCard(s.overdue, 'באיחור'),
    );
    root.appendChild(grid);

    // ----- Phase distribution -----
    const dist = H.el('div', { class: 'phases-dist' });
    dist.appendChild(H.el('div', { class: 'section-title' }, 'פילוג שלבים'));
    const total = Math.max(1, s.activeCount);
    for (const phase of Engine.PHASE_ORDER) {
      const n = s.phaseDist[phase] || 0;
      const pct = Math.round((n / total) * 100);
      dist.appendChild(H.el('div', { class: 'row-line' },
        H.el('span', { class: 'badge phase-' + phase }, Engine.PHASE_LABELS[phase]),
        H.el('div', { class: 'bar' }, H.el('i', { style: { width: pct + '%' } })),
        H.el('div', { style: { textAlign: 'left', fontVariantNumeric: 'tabular-nums' } }, String(n)),
      ));
    }
    root.appendChild(dist);

    // ----- Heatmap (last 90 days) -----
    root.appendChild(buildHeatmap(s.heatmap));

    if (s.archivedCount > 0) {
      root.appendChild(H.el('div', { class: 'hint' }, `${s.archivedCount} יחידות בארכיון.`));
    }
  }

  function statCard(num, lbl) {
    return H.el('div', { class: 'stat-card' },
      H.el('div', { class: 'num' }, String(num)),
      H.el('div', { class: 'lbl' }, lbl),
    );
  }

  function buildHeatmap(heatmap) {
    const wrap = H.el('div', { style: { marginTop: '18px' } });
    wrap.appendChild(H.el('div', { class: 'section-title' }, 'פעילות 90 הימים האחרונים'));

    const grid = H.el('div', { class: 'heatmap' });
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Calculate max count for normalization
    let max = 0;
    for (const k of Object.keys(heatmap)) max = Math.max(max, heatmap[k]);

    for (let i = 89; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      // Events are stored with local-date ISO via H.todayISO(); match that here
      // (do NOT use toISOString — that's UTC and skews late-night entries by one day).
      const iso = H.todayISOFromDate(d);
      const count = heatmap[iso] || 0;
      // Heatmap intensity (1..4). When `max <= 1`, every active cell would
      // otherwise jump to the brightest level 4 — looks alarmist. Cap at 2
      // until there's enough activity to differentiate meaningfully.
      const level = count === 0 ? 0
        : max <= 1 ? 2
        : Math.min(4, Math.ceil((count / max) * 4));
      const cell = H.el('div', {
        class: 'heat-cell h' + level,
        title: `${iso}: ${count} חזרות`,
      });
      grid.appendChild(cell);
    }
    wrap.appendChild(grid);

    const legend = H.el('div', { class: 'heatmap-legend' });
    legend.appendChild(H.el('span', {}, 'פחות'));
    for (let l = 0; l <= 4; l++) legend.appendChild(H.el('div', { class: 'heat-cell h' + l }));
    legend.appendChild(H.el('span', {}, 'יותר'));
    wrap.appendChild(legend);

    return wrap;
  }

  window.MZ.Views.Stats = { render: renderStats };
})();
