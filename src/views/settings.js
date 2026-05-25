/* ============================================================
   views/settings.js — settings + import/export/reset
   ============================================================ */
window.MZ = window.MZ || {};
window.MZ.Views = window.MZ.Views || {};

(() => {
  const H = window.MZ.H;
  const State = window.MZ.State;
  const Store = window.MZ.Store;
  const Reminders = window.MZ.Reminders;

  // Active tab persisted across re-renders so changing a field doesn't bounce
  // the user back to the first tab.
  let activeTab = 'method';

  /**
   * Tab definitions — each owns its title, icon (FluentUI-equivalent SVG path)
   * and a render function. The render fn returns an array of DOM nodes for the
   * content pane. Design mirrors Otzaria's own settings (sidebar + cards).
   */
  function tabs() {
    const s = State.settings;
    return [
      {
        id: 'method', label: 'שיטת חזרות', icon: iconMethod(),
        render: () => [
          card('יעדי שלבים', 'מספר חזרות בכל שלב לפני המעבר לשלב הבא', [
            numRow('יעד למידות עיוניות (שלב הלימוד)', s.phaseTargets.learn, (v) => { s.phaseTargets.learn = v; }),
            numRow('יעד שינונים צמודים', s.phaseTargets.drill, (v) => { s.phaseTargets.drill = v; }),
            numRow('יעד חזרות יומיות', s.phaseTargets.daily, (v) => { s.phaseTargets.daily = v; }),
            numRow('יעד חזרות שבועיות (עד מעבר לחודשי)', s.phaseTargets.weekly, (v) => { s.phaseTargets.weekly = v; }),
          ]),
          card('פערי תזמון', 'הזמן (בימים) בין חזרה לחזרה הבאה בכל שלב', [
            numRow('פער בין למידות עיוניות', s.spacing.learn, (v) => { s.spacing.learn = v; }),
            numRow('פער בין חזרות יומיות', s.spacing.daily, (v) => { s.spacing.daily = v; }),
            numRow('פער בין חזרות שבועיות', s.spacing.weekly, (v) => { s.spacing.weekly = v; }),
            numRow('פער בין חזרות חודשיות', s.spacing.monthly, (v) => { s.spacing.monthly = v; }, 1, 90),
          ]),
        ],
      },
      {
        id: 'review', label: 'מצב חזרה', icon: iconReview(),
        render: () => [
          card('התנהגות חזרה', null, [
            switchRow('מצב מבחן עצמי', !!s.selfTestMode, (v) => { s.selfTestMode = v; }, 'הסיכום מטושטש עד שמלחיצים "חשוף" — תזכיר לעצמך את הסיכום בראש, ואז גלה.'),
            switchRow('חזרה קצרה ביום ראשון', !!s.shortReviewOnSunday, (v) => { s.shortReviewOnSunday = v; }, 'לפי שיטת 4-8-5: חזרה שנופלת ביום ראשון מסומנת כ"קצרה" (לא מלאה).'),
            switchRow('אכוף כלל 24 שעות', !!s.enforce24HourRule, (v) => { s.enforce24HourRule = v; }, 'הצג אזהרה כאשר עברו יותר מ־24 שעות מהחזרה האחרונה. מומלץ — כך עובדת השיטה במקור.'),
          ]),
          card('שבת ויום שישי', null, [
            switchRow('דלג על שבת לחלוטין', !!s.skipShabbat, (v) => { s.skipShabbat = v; }, 'חזרה שנופלת בשבת תזוז ליום הבא. ההשפעה תיכנס לתוקף לחזרות חדשות.'),
            switchRow('דלג על יום שישי', !!s.skipFriday, (v) => { s.skipFriday = v; }, 'מתאים לערב שבת או למי שאינו לומד ביום שישי. ניתן להפעיל יחד עם דילוג שבת.'),
          ]),
        ],
      },
      {
        id: 'reminders', label: 'תזכורות', icon: iconBell(),
        render: () => [
          card('התראות מערכת', null, [
            switchRow('תזכורת יומית במערכת ההפעלה', !!s.reminders.enabled, (v) => { s.reminders.enabled = v; }),
            textRow('שעה לתזכורת', s.reminders.dailyAt, (v) => { s.reminders.dailyAt = v; }, 'HH:MM'),
            switchRow('שעה חכמה — אחרי צאת הכוכבים', !!s.reminders.smartTimeAfterTzet, (v) => { s.reminders.smartTimeAfterTzet = v; }, 'דורש הרשאת לוח שנה; דוחה תזכורת לזמן צאת הכוכבים של היום'),
            switchRow('השבת תזכורות בשבת', !!s.reminders.respectShabbat, (v) => { s.reminders.respectShabbat = v; }),
            switchRow('השבת תזכורות ביום טוב', !!s.reminders.respectYomTov, (v) => { s.reminders.respectYomTov = v; }),
          ]),
        ],
      },
      {
        id: 'reader', label: 'שילוב עם הקורא', icon: iconBook(),
        render: () => [
          card('אינטגרציה', null, [
            switchRow('הצע חזרה כשהקורא נמצא ביחידה', !!s.showSuggestionBanner, (v) => { s.showSuggestionBanner = v; }),
            switchRow('סמן בהדגשה יחידות שנפתחו', !!s.highlightInReader, (v) => { s.highlightInReader = v; }),
            switchRow('פרסם חזרות עתידיות ללוח השנה של אוצריא', !!s.publishToCalendar, (v) => { s.publishToCalendar = v; }, 'יוצר אירוע פתוח לכל יחידה בתוך 14 הימים הבאים'),
          ]),
          card('תצוגה', null, [
            switchRow('הצג תאריך עברי בכותרת', !!s.showHebrewDate, (v) => { s.showHebrewDate = v; }),
          ]),
        ],
      },
      {
        id: 'data', label: 'נתונים', icon: iconData(),
        render: () => {
          const exportRow = H.el('div', { class: 'set-row actions' },
            H.el('div', { class: 'lbl' },
              H.el('span', {}, 'ייצוא נתונים'),
              H.el('small', {}, 'הורדת כל היחידות, הסיכומים וההיסטוריה כקובץ.'),
            ),
            H.el('div', { style: { display: 'flex', gap: '8px' } },
              H.el('button', { class: 'btn primary small', onclick: exportJson }, 'JSON'),
              H.el('button', { class: 'btn ghost small', onclick: exportCsv }, 'CSV'),
            ),
          );
          const importRow = H.el('div', { class: 'set-row actions' },
            H.el('div', { class: 'lbl' },
              H.el('span', {}, 'ייבוא נתונים'),
              H.el('small', {}, 'טען קובץ JSON שיוצא בעבר. הנתונים הקיימים יוחלפו.'),
            ),
            H.el('button', { class: 'btn small', onclick: importJson }, 'בחר קובץ…'),
          );
          const resetRow = H.el('div', { class: 'set-row actions danger' },
            H.el('div', { class: 'lbl' },
              H.el('span', {}, 'איפוס מלא'),
              H.el('small', {}, 'ימחק את כל היחידות, ההגדרות וההיסטוריה. אין דרך חזרה.'),
            ),
            H.el('button', { class: 'btn danger small', onclick: confirmReset }, 'איפוס…'),
          );
          return [
            card('ייצוא וייבוא', null, [exportRow, importRow]),
            card('פעולות הרסניות', null, [resetRow]),
          ];
        },
      },
    ];
  }

  function renderSettings(root) {
    root.innerHTML = '';

    const allTabs = tabs();
    if (!allTabs.find((t) => t.id === activeTab)) activeTab = allTabs[0].id;

    const wrap = H.el('div', { class: 'settings-layout' });
    const sidebar = H.el('aside', { class: 'settings-sidebar' });
    const content = H.el('section', { class: 'settings-content' });

    // ----- Sidebar (right side, RTL) -----
    sidebar.appendChild(H.el('h2', { class: 'settings-sidebar-title' }, 'הגדרות'));
    const navList = H.el('div', { class: 'settings-nav' });
    for (const t of allTabs) {
      const btn = H.el('button', {
        class: 'settings-nav-item' + (t.id === activeTab ? ' active' : ''),
        type: 'button',
        onclick: () => { activeTab = t.id; renderSettings(root); },
      },
        H.el('span', { class: 'sn-icon' }, t.icon),
        H.el('span', { class: 'sn-label' }, t.label),
      );
      navList.appendChild(btn);
    }
    sidebar.appendChild(navList);

    // ----- Content pane -----
    const current = allTabs.find((t) => t.id === activeTab);
    content.appendChild(H.el('h1', { class: 'settings-content-title' }, current.label));
    const cardsWrap = H.el('div', { class: 'settings-cards' });
    for (const node of current.render()) cardsWrap.appendChild(node);
    content.appendChild(cardsWrap);

    // Save bar — pinned at the bottom of the content area
    content.appendChild(H.el('div', { class: 'settings-savebar' },
      H.el('button', { class: 'btn ghost', onclick: cancelChanges }, 'בטל שינויים'),
      H.el('button', { class: 'btn primary', onclick: save }, 'שמור הגדרות'),
    ));

    wrap.append(sidebar, content);
    root.appendChild(wrap);
  }

  // ---------- Icons (FluentUI-style SVG, 20px) ----------
  function svgIcon(d) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('fill', 'currentColor');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
    return svg;
  }
  function iconMethod()  { return svgIcon('M3.5 5A1.5 1.5 0 0 1 5 3.5h14A1.5 1.5 0 0 1 20.5 5v14a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5Zm3 2.75a.75.75 0 0 0 0 1.5h11a.75.75 0 0 0 0-1.5h-11Zm0 4a.75.75 0 0 0 0 1.5h11a.75.75 0 0 0 0-1.5h-11Zm0 4a.75.75 0 0 0 0 1.5h7a.75.75 0 0 0 0-1.5h-7Z'); }
  function iconReview()  { return svgIcon('M12 4a8 8 0 1 1-8 8 .75.75 0 0 0-1.5 0 9.5 9.5 0 1 0 2.78-6.72V4.5a.75.75 0 0 0-1.5 0v3.25c0 .41.34.75.75.75H7.78a.75.75 0 0 0 0-1.5H5.66A8 8 0 0 1 12 4Zm.75 3.25a.75.75 0 0 0-1.5 0V12c0 .2.08.39.22.53l2.75 2.75a.75.75 0 1 0 1.06-1.06l-2.53-2.53V7.25Z'); }
  function iconBell()    { return svgIcon('M12 2a6 6 0 0 0-6 6v3.16c0 .55-.16 1.09-.45 1.55l-1.34 2.14A1.5 1.5 0 0 0 5.48 17h13.04a1.5 1.5 0 0 0 1.27-2.15l-1.34-2.14a3 3 0 0 1-.45-1.55V8a6 6 0 0 0-6-6Zm-2.25 16.5a.75.75 0 0 0 0 1.5h4.5a.75.75 0 0 0 0-1.5h-4.5Z'); }
  function iconBook()    { return svgIcon('M5 3.5h4.75c.97 0 1.84.41 2.45 1.07A3.49 3.49 0 0 1 14.65 3.5H19.5A1.5 1.5 0 0 1 21 5v12.5a1.5 1.5 0 0 1-1.5 1.5h-5.05a2 2 0 0 0-1.42.59l-.47.47a.75.75 0 0 1-1.06 0l-.47-.47a2 2 0 0 0-1.42-.59H4.5A1.5 1.5 0 0 1 3 17.5V5a1.5 1.5 0 0 1 1.5-1.5H5Zm6.25 13V7.25A1.75 1.75 0 0 0 9.5 5.5H5v11.5h4.83c.5 0 .99.12 1.42.34Zm1.5 0c.43-.22.92-.34 1.42-.34H19.5V5.5h-4.75A1.75 1.75 0 0 0 13 7.25v9.25Z'); }
  function iconData()    { return svgIcon('M12 2c-4.42 0-8 1.34-8 3v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5c0-1.66-3.58-3-8-3ZM5.5 7.13c.41.22.89.41 1.42.57A18 18 0 0 0 12 8.25c1.81 0 3.55-.19 5.08-.55a8 8 0 0 0 1.42-.57V10c0 .43-2.17 1.75-6.5 1.75S5.5 10.43 5.5 10V7.13Zm0 5.13c.41.22.89.4 1.42.56A18 18 0 0 0 12 13.5c1.81 0 3.55-.19 5.08-.55a8 8 0 0 0 1.42-.56v2.86c0 .43-2.17 1.75-6.5 1.75s-6.5-1.32-6.5-1.75V12.26Z'); }

  async function cancelChanges() {
    // Reload from disk (or queue) — single read, doesn't block input.
    State.settings = await Store.loadSettings();
    window.MZ.App.go('settings');
    H.hostToast('שינויים בוטלו', 'info');
  }

  function save() {
    // Optimistic: settings already mutated in memory. Queue write & refresh in background.
    State.persistSettings();
    window.MZ.Reminders.refreshSoon();
    window.MZ.App.refreshHebrewDate();
    H.hostToast('ההגדרות נשמרו', 'success');
  }

  // ---------- Card helpers ----------
  // Otzaria pattern: external title above a borderless rounded card; rows are
  // separated by divider lines (not by row borders).
  function card(title, subtitle, children) {
    // Backward-compat: if subtitle was actually the children array, shift args.
    if (Array.isArray(subtitle)) { children = subtitle; subtitle = null; }
    const wrap = H.el('div', { class: 'settings-card-wrap' });
    const header = H.el('div', { class: 'settings-card-header' });
    header.appendChild(H.el('div', { class: 'settings-card-title' }, title));
    if (subtitle) header.appendChild(H.el('div', { class: 'settings-card-subtitle' }, subtitle));
    wrap.appendChild(header);
    const body = H.el('div', { class: 'settings-card-body' });
    for (const ch of (children || [])) body.appendChild(ch);
    wrap.appendChild(body);
    return wrap;
  }

  function numRow(label, value, onChange, min = 1, max = 60) {
    const input = H.el('input', {
      type: 'number', class: 'num-input',
      min: String(min), max: String(max),
      value: String(value),
    });
    input.onchange = () => {
      const v = Math.max(min, Math.min(max, parseInt(input.value, 10) || min));
      input.value = String(v);
      onChange(v);
    };
    return H.el('div', { class: 'set-row' },
      H.el('div', { class: 'lbl' }, label),
      input,
    );
  }

  function textRow(label, value, onChange, placeholder = '') {
    const input = H.el('input', {
      type: 'text', class: 'num-input',
      style: { width: '90px' },
      value: value || '',
      placeholder,
    });
    input.onchange = () => onChange(input.value.trim());
    return H.el('div', { class: 'set-row' },
      H.el('div', { class: 'lbl' }, label),
      input,
    );
  }

  function switchRow(label, value, onChange, sub = '') {
    const inp = H.el('input', { type: 'checkbox' });
    inp.checked = !!value;
    inp.onchange = () => onChange(inp.checked);
    const wrap = H.el('label', { class: 'switch' }, inp, H.el('span', { class: 'slider' }));
    return H.el('div', { class: 'set-row' },
      H.el('div', { class: 'lbl' },
        H.el('span', {}, label),
        sub ? H.el('small', {}, sub) : null,
      ),
      wrap,
    );
  }

  // ---------- Import / Export ----------
  function exportJson() {
    const dump = {
      version: 1,
      exportedAt: new Date().toISOString(),
      units: State.units,
      settings: State.settings,
      streak: State.streak,
    };
    download(JSON.stringify(dump, null, 2), `mezumanim-export-${H.todayISO()}.json`, 'application/json');
    H.hostToast('הקובץ הורד', 'success');
  }

  function exportCsv() {
    const rows = [['id', 'title', 'book', 'ref', 'phase', 'phaseStep', 'createdAt', 'nextDue', 'totalReps', 'tags']];
    for (const u of State.units) {
      rows.push([
        u.id, u.title, u.source?.book || '', u.source?.ref || '',
        u.phase, u.phaseStep, u.createdAt, u.nextDue || '',
        u.stats?.totalReps || 0, (u.tags || []).join(';'),
      ]);
    }
    const csv = '﻿' + rows.map((row) => row.map(csvCell).join(',')).join('\n');
    download(csv, `mezumanim-units-${H.todayISO()}.csv`, 'text/csv');
    H.hostToast('CSV הורד', 'success');
  }

  function csvCell(v) {
    const s = String(v ?? '');
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  function download(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = H.el('a', { href: url, download: filename });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function importJson() {
    const input = H.el('input', { type: 'file', accept: 'application/json' });
    input.onchange = async () => {
      const file = input.files?.[0]; if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (!Array.isArray(data.units)) throw new Error('פורמט לא תקין: חסר שדה היחידות');
        const confirmed = await H.hostConfirm({
          title: 'אישור ייבוא',
          content: `מייבא ${data.units.length} יחידות. הנתונים הקיימים יוחלפו. להמשיך?`,
          danger: true,
          subtitle: 'לא ניתן לבטל לאחר האישור.',
        });
        if (!confirmed) return;
        State.units = data.units;
        if (data.settings) State.settings = { ...Store.DEFAULT_SETTINGS, ...data.settings };
        if (data.streak) State.streak = data.streak;
        State.persistUnits();
        State.persistSettings();
        State.persistStreak();
        window.MZ.Reminders.refreshSoon();
        window.MZ.App.go('today');
        H.hostToast('הייבוא הושלם', 'success');
      } catch (e) {
        H.hostToast('שגיאת ייבוא: ' + e.message, 'error');
      }
    };
    input.click();
  }

  async function confirmReset() {
    const confirmed = await H.hostConfirm({
      title: 'איפוס מלא',
      content: 'פעולה זו תמחק את כל היחידות, ההגדרות והרצף.',
      subtitle: 'לא ניתן לשחזר לאחר האישור.',
      danger: true,
    });
    if (!confirmed) return;
    State.units = [];
    State.settings = JSON.parse(JSON.stringify(Store.DEFAULT_SETTINGS));
    State.streak = { current: 0, longest: 0, lastReviewDate: null };
    State.persistUnits();
    State.persistSettings();
    State.persistStreak();
    // Cancellations need to happen — fire-and-forget so UI doesn't wait
    window.MZ.Reminders.cancelAll().catch(() => {});
    window.MZ.Reminders.unpublishAllCalendar().catch(() => {});
    window.MZ.App.go('today');
    H.hostToast('הכול אופס', 'success');
  }

  window.MZ.Views.Settings = { render: renderSettings };
})();
