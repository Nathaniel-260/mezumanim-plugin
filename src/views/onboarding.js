/* ============================================================
   views/onboarding.js — first-run welcome + create-from-template
   ============================================================ */
window.MZ = window.MZ || {};
window.MZ.Views = window.MZ.Views || {};

(() => {
  const H = window.MZ.H;
  const State = window.MZ.State;
  const Store = window.MZ.Store;
  const Engine = window.MZ.Engine;

  function render(root) {
    root.innerHTML = '';
    const box = H.el('div', { class: 'card onboarding' });
    box.appendChild(H.el('div', { class: 'ob-icon', html: H.iconSvg('book', { size: 48 }) }));
    box.appendChild(H.el('h2', {}, 'ברוך הבא לשיטת המזומנים'));
    box.appendChild(H.el('p', {},
      'התוסף יעזור לך לזכור את מה שלמדת — סיכום קצר, חזרות מובְנות, וזמינות מיידית בפה.',
    ));
    box.appendChild(H.el('p', {},
      H.el('b', {}, 'הזרימה: '),
      'לומדים → כותבים סיכום קצר → חוזרים על הסיכום בשלבים — יומי, שבועי, חודשי. ',
      'התוסף מתזכר אותך, סופר את הרצף, ומסמן יחידות "מזומנות".',
    ));

    box.appendChild(H.el('div', { class: 'ob-actions' },
      H.el('button', {
        class: 'btn primary',
        onclick: () => {
          markOnboarded();
          window.MZ.Views.UnitEditor.open(null);
        },
      }, 'צור יחידה ראשונה'),
      H.el('button', {
        class: 'btn ghost',
        onclick: async () => {
          markOnboarded();
          window.MZ.App.go('plans');
        },
      }, 'בחר תבנית שיטה'),
      H.el('button', {
        class: 'btn ghost',
        onclick: () => {
          markOnboarded();
          window.MZ.App.go('today');
        },
      }, 'דלג'),
    ));

    root.appendChild(box);
  }

  function markOnboarded() {
    State.onboarded = true;
    Store.saveOnboarded(true); // fire-and-forget — write queue handles it
  }

  window.MZ.Views.Onboarding = { render };
})();
