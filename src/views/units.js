/* ============================================================
   views/units.js — full list, search, filter, sort
   ============================================================ */
window.MZ = window.MZ || {};
window.MZ.Views = window.MZ.Views || {};

(() => {
  const H = window.MZ.H;
  const State = window.MZ.State;
  const Engine = window.MZ.Engine;

  let filterPhase = '';
  let sortBy = 'nextDue';
  let query = '';

  function renderUnits(root) {
    root.innerHTML = '';

    const top = H.el('div', { class: 'units-toolbar' });
    const searchInput = H.el('input', {
      type: 'text',
      class: 'search-input',
      placeholder: 'חיפוש כותרת/ספר…',
      value: query,
    });
    searchInput.addEventListener('input', H.debounce(() => { query = searchInput.value.trim(); paint(); }, 200));

    const filterSelect = H.el('select', { class: 'select', 'aria-label': 'סינון לפי שלב' });
    filterSelect.appendChild(H.el('option', { value: '' }, 'כל השלבים'));
    for (const [k, v] of Object.entries(Engine.PHASE_LABELS)) {
      filterSelect.appendChild(H.el('option', { value: k, selected: filterPhase === k }, v));
    }
    filterSelect.onchange = () => { filterPhase = filterSelect.value; paint(); };

    const sortSelect = H.el('select', { class: 'select', 'aria-label': 'סדר לפי' });
    for (const [v, label] of [
      ['nextDue', 'מיון: חזרה הבאה'],
      ['title', 'מיון: שם'],
      ['createdAt', 'מיון: תאריך יצירה'],
      ['totalReps', 'מיון: מספר חזרות'],
    ]) {
      sortSelect.appendChild(H.el('option', { value: v, selected: sortBy === v }, label));
    }
    sortSelect.onchange = () => { sortBy = sortSelect.value; paint(); };

    top.append(
      searchInput,
      filterSelect,
      sortSelect,
      H.el('button', {
        class: 'btn primary small',
        onclick: () => window.MZ.Views.UnitEditor.open(null),
      }, '+ חדש'),
    );
    root.appendChild(top);

    const list = H.el('div', { id: 'unitsList' });
    root.appendChild(list);

    function paint() {
      list.innerHTML = '';
      let arr = State.units.filter((u) => {
        if (filterPhase && u.phase !== filterPhase) return false;
        if (query) {
          const hay = (u.title + ' ' + (u.source?.book || '') + ' ' + (u.tags || []).join(' ')).toLowerCase();
          if (!hay.includes(query.toLowerCase())) return false;
        }
        return true;
      });
      arr.sort((a, b) => {
        if (sortBy === 'title') return (a.title || '').localeCompare(b.title || '', 'he');
        if (sortBy === 'createdAt') return (b.createdAt || '').localeCompare(a.createdAt || '');
        if (sortBy === 'totalReps') return (b.stats?.totalReps || 0) - (a.stats?.totalReps || 0);
        return (a.nextDue || '9999').localeCompare(b.nextDue || '9999');
      });

      list.appendChild(H.el('div', {
        style: { marginBottom: '8px', fontSize: '0.85em', opacity: '0.7' },
      }, `${arr.length} מתוך ${State.units.length} יחידות`));

      if (arr.length === 0) {
        list.appendChild(H.el('div', { class: 'queue-empty' },
          H.el('div', { class: 'ico', html: H.iconSvg('book', { size: 28 }) }),
          H.el('div', {}, State.units.length === 0
            ? 'אין יחידות עדיין. צור את הראשונה.'
            : 'אין יחידות שמתאימות לסינון.'),
        ));
        return;
      }

      for (const u of arr) {
        list.appendChild(buildCard(u));
      }
    }

    const fab = H.el('button', {
      class: 'fab',
      title: 'הוסף יחידה',
      'aria-label': 'הוסף יחידה',
      html: H.iconSvg('add'),
      onclick: () => window.MZ.Views.UnitEditor.open(null),
    });
    root.appendChild(fab);

    function buildCard(u) {
      const overdue = Engine.isOverdue(u, H.todayISO());
      const refTxt = u.source?.book
        ? u.source.book + (u.source.ref ? ' · ' + u.source.ref : '')
        : '';
      return H.el('div', { class: 'unit-card' },
        H.el('div', { class: 'uc-body' },
          H.el('div', { class: 'uc-title' }, u.title),
          H.el('div', { class: 'uc-meta' },
            H.el('span', { class: 'badge phase-' + u.phase }, Engine.PHASE_LABELS[u.phase]),
            overdue ? H.el('span', { class: 'badge overdue' }, 'איחור') : null,
            refTxt ? H.el('span', {}, refTxt) : null,
            H.el('span', {}, 'חזרה: ' + H.formatDueShort(u.nextDue)),
            H.el('span', {}, `${u.stats?.totalReps || 0} חזרות`),
            (u.tags || []).length ? H.el('span', { style: { opacity: '0.65' } }, (u.tags || []).join(' · ')) : null,
          ),
        ),
        Engine.isActionable(u) && Engine.isDueToday(u)
          ? H.el('button', {
              class: 'btn primary small',
              onclick: () => window.MZ.Views.Review.start(u.id),
            }, 'חזור')
          : null,
        H.el('button', {
          class: 'btn ghost small',
          onclick: () => window.MZ.Views.UnitEditor.open(u.id),
        }, 'ערוך'),
      );
    }

    paint();
  }

  window.MZ.Views.Units = { render: renderUnits };
})();
