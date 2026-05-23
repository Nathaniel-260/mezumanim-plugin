/* ============================================================
   views/plans.js — method templates: built-in (Or Olam) + user-custom.
   Supports: activate, create new, edit, delete, export, import.
   ============================================================ */
window.MZ = window.MZ || {};
window.MZ.Views = window.MZ.Views || {};

(() => {
  const H = window.MZ.H;
  const State = window.MZ.State;
  const Engine = window.MZ.Engine;

  // In-memory editor state — null = closed; object = open for that template id (or new)
  let editorOpen = null;

  function renderPlans(root) {
    root.innerHTML = '';

    const active = Engine.findTemplate(State.settings.activeTemplate, State.settings);
    root.appendChild(H.el('div', { class: 'hint' },
      H.el('span', {}, 'תבנית פעילה: '),
      H.el('b', {}, active.name),
      H.el('br'),
      H.el('small', {}, 'החלפת תבנית מעדכנת את יעדי השלבים והפערים — משפיע על יחידות חדשות וחזרות עתידיות.'),
    ));

    // ----- Built-in templates -----
    const builtIns = Engine.METHOD_TEMPLATES;
    if (builtIns.length > 0) {
      root.appendChild(H.el('div', { class: 'section-title' }, 'תבנית מובנית'));
      for (const t of builtIns) root.appendChild(buildTemplateCard(t, false));
    }

    // ----- Custom templates -----
    const customs = State.settings.customTemplates || [];
    root.appendChild(H.el('div', { class: 'section-title', style: { marginTop: '18px' } },
      `תבניות מותאמות אישית${customs.length ? ` (${customs.length})` : ''}`,
    ));
    if (customs.length === 0) {
      root.appendChild(H.el('div', { class: 'hint' }, 'עדיין לא יצרת תבנית מותאמת. לחץ "+ צור תבנית חדשה" למטה.'));
    } else {
      for (const t of customs) root.appendChild(buildTemplateCard(t, true));
    }

    // ----- Actions bar -----
    root.appendChild(H.el('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '18px' } },
      H.el('button', { class: 'btn primary', onclick: () => openEditor(null) }, '+ צור תבנית חדשה'),
      H.el('button', { class: 'btn ghost', onclick: exportTemplates }, 'ייצא תבניות'),
      H.el('button', { class: 'btn ghost', onclick: importTemplates }, 'ייבא תבניות…'),
    ));

    // ----- Inline editor -----
    if (editorOpen) root.appendChild(buildEditor(editorOpen));
  }

  function buildTemplateCard(t, isCustom) {
    const isActive = State.settings.activeTemplate === t.id;
    const card = H.el('div', { class: 'template-card' + (isActive ? ' active' : '') });
    card.appendChild(H.el('h4', {},
      t.name,
      isActive ? H.el('span', { class: 'badge' }, 'פעיל') : null,
      isCustom ? H.el('span', { class: 'badge ghost', style: { marginInlineStart: '6px' } }, 'מותאם') : null,
    ));
    if (t.description) card.appendChild(H.el('p', {}, t.description));
    card.appendChild(H.el('div', { class: 'targets' },
      H.el('span', { class: 'badge phase-learn' }, `${t.phaseTargets.learn} למידות`),
      H.el('span', { class: 'badge phase-drill' }, `${t.phaseTargets.drill} שינונים`),
      H.el('span', { class: 'badge phase-daily' }, `${t.phaseTargets.daily} יומיות`),
      H.el('span', { class: 'badge phase-weekly' }, `${t.phaseTargets.weekly} שבועיות`),
    ));

    const actions = H.el('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' } });
    if (!isActive) {
      actions.appendChild(H.el('button', {
        class: 'btn primary small',
        onclick: () => activate(t),
      }, 'הפעל תבנית'));
    }
    if (isCustom) {
      actions.appendChild(H.el('button', {
        class: 'btn ghost small',
        onclick: () => openEditor(t),
      }, 'ערוך'));
      actions.appendChild(H.el('button', {
        class: 'btn danger small',
        onclick: () => deleteCustom(t),
      }, 'מחק'));
    }
    if (actions.children.length > 0) card.appendChild(actions);
    return card;
  }

  function activate(t) {
    State.settings.activeTemplate = t.id;
    State.settings.phaseTargets = { ...t.phaseTargets };
    State.settings.spacing = { ...t.spacing };
    State.persistSettings();
    window.MZ.Reminders.refreshSoon();
    H.hostToast('התבנית הופעלה: ' + t.name, 'success');
    window.MZ.App.go('plans');
  }

  // ---------- Editor (create / edit) ----------
  function openEditor(t) {
    editorOpen = t ? { ...t, phaseTargets: { ...t.phaseTargets }, spacing: { ...t.spacing } } : freshTemplate();
    window.MZ.App.go('plans');
    setTimeout(() => {
      const el = document.querySelector('.template-editor');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  }

  function freshTemplate() {
    return {
      id: '',
      name: '',
      description: '',
      phaseTargets: { learn: 4, drill: 8, daily: 5, weekly: 4 },
      spacing: { learn: 1, drill: 0, daily: 1, weekly: 7, monthly: 30 },
    };
  }

  function buildEditor(t) {
    const isNew = !t.id;
    const wrap = H.el('div', { class: 'template-editor card', style: { marginTop: '14px' } });
    wrap.appendChild(H.el('h3', {}, isNew ? 'תבנית חדשה' : 'עריכת תבנית'));

    const nameInp = H.el('input', {
      type: 'text', class: 'num-input', dir: 'rtl',
      style: { width: '100%' }, value: t.name, placeholder: 'שם התבנית',
    });
    nameInp.oninput = () => { t.name = nameInp.value; };
    wrap.appendChild(labelRow('שם', nameInp));

    const descInp = H.el('textarea', {
      class: 'num-input', dir: 'rtl', rows: '2',
      style: { width: '100%', resize: 'vertical' },
      placeholder: 'תיאור קצר (מה התבנית מיועדת ל)',
    });
    descInp.value = t.description || '';
    descInp.oninput = () => { t.description = descInp.value; };
    wrap.appendChild(labelRow('תיאור', descInp));

    // Phase targets
    wrap.appendChild(H.el('div', { class: 'section-title', style: { marginTop: '10px' } }, 'יעדי שלבים'));
    wrap.appendChild(numRow('יעד למידות עיוניות', t.phaseTargets.learn, 1, 30, (v) => { t.phaseTargets.learn = v; }));
    wrap.appendChild(numRow('יעד שינונים', t.phaseTargets.drill, 1, 30, (v) => { t.phaseTargets.drill = v; }));
    wrap.appendChild(numRow('יעד חזרות יומיות', t.phaseTargets.daily, 1, 30, (v) => { t.phaseTargets.daily = v; }));
    wrap.appendChild(numRow('יעד חזרות שבועיות', t.phaseTargets.weekly, 1, 30, (v) => { t.phaseTargets.weekly = v; }));

    // Spacing
    wrap.appendChild(H.el('div', { class: 'section-title', style: { marginTop: '10px' } }, 'פערי תזמון (ימים)'));
    wrap.appendChild(numRow('בין למידות', t.spacing.learn, 0, 14, (v) => { t.spacing.learn = v; }));
    wrap.appendChild(numRow('בין יומיות', t.spacing.daily, 1, 14, (v) => { t.spacing.daily = v; }));
    wrap.appendChild(numRow('בין שבועיות', t.spacing.weekly, 1, 30, (v) => { t.spacing.weekly = v; }));
    wrap.appendChild(numRow('בין חודשיות', t.spacing.monthly, 7, 120, (v) => { t.spacing.monthly = v; }));

    wrap.appendChild(H.el('div', { style: { display: 'flex', gap: '8px', marginTop: '12px', justifyContent: 'flex-end' } },
      H.el('button', { class: 'btn ghost', onclick: () => { editorOpen = null; window.MZ.App.go('plans'); } }, 'בטל'),
      H.el('button', { class: 'btn primary', onclick: () => saveEditor(t, isNew) }, isNew ? 'צור תבנית' : 'שמור שינויים'),
    ));
    return wrap;
  }

  function saveEditor(t, isNew) {
    if (!t.name?.trim()) {
      H.hostToast('יש להזין שם לתבנית', 'error');
      return;
    }
    const normalized = Engine.normalizeTemplate(t);
    if (!normalized) {
      H.hostToast('תבנית לא תקינה', 'error');
      return;
    }
    const customs = State.settings.customTemplates || [];
    if (isNew) {
      State.settings.customTemplates = [...customs, normalized];
    } else {
      State.settings.customTemplates = customs.map((x) => x.id === normalized.id ? normalized : x);
      // If the edited template is active, re-apply its targets immediately.
      if (State.settings.activeTemplate === normalized.id) {
        State.settings.phaseTargets = { ...normalized.phaseTargets };
        State.settings.spacing = { ...normalized.spacing };
      }
    }
    State.persistSettings();
    window.MZ.Reminders.refreshSoon();
    editorOpen = null;
    H.hostToast(isNew ? 'תבנית נוצרה' : 'תבנית עודכנה', 'success');
    window.MZ.App.go('plans');
  }

  async function deleteCustom(t) {
    const confirmed = await H.hostConfirm({
      title: 'מחיקת תבנית',
      content: `למחוק את "${t.name}"?`,
      subtitle: 'יחידות שכבר נוצרו לא יושפעו.',
      danger: true,
    });
    if (!confirmed) return;
    State.settings.customTemplates = (State.settings.customTemplates || []).filter((x) => x.id !== t.id);
    // If the deleted one was active, fall back to the first built-in.
    if (State.settings.activeTemplate === t.id) {
      const fallback = Engine.METHOD_TEMPLATES[0];
      State.settings.activeTemplate = fallback.id;
      State.settings.phaseTargets = { ...fallback.phaseTargets };
      State.settings.spacing = { ...fallback.spacing };
    }
    State.persistSettings();
    window.MZ.Reminders.refreshSoon();
    H.hostToast('התבנית נמחקה', 'success');
    window.MZ.App.go('plans');
  }

  // ---------- Export / Import (templates only — NO study material) ----------
  function exportTemplates() {
    const customs = State.settings.customTemplates || [];
    if (customs.length === 0) {
      H.hostToast('אין תבניות מותאמות לייצוא', 'info');
      return;
    }
    const dump = {
      kind: 'mezumanim-templates',
      version: 1,
      exportedAt: new Date().toISOString(),
      templates: customs,
    };
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = H.el('a', { href: url, download: `mezumanim-templates-${H.todayISO()}.json` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    H.hostToast(`יוצאו ${customs.length} תבניות`, 'success');
  }

  function importTemplates() {
    const input = H.el('input', { type: 'file', accept: 'application/json' });
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        // Accept either {templates: [...]} (our format) or a bare array.
        const raw = Array.isArray(data) ? data
          : Array.isArray(data?.templates) ? data.templates
          : null;
        if (!raw) throw new Error('פורמט לא תקין: חסר templates');

        const incoming = raw.map(Engine.normalizeTemplate).filter(Boolean);
        if (incoming.length === 0) throw new Error('אין תבניות תקינות בקובץ');

        // Confirm before merging — count both new and replacements
        const existingIds = new Set((State.settings.customTemplates || []).map((t) => t.id));
        const replacements = incoming.filter((t) => existingIds.has(t.id)).length;
        const additions = incoming.length - replacements;
        const confirmed = await H.hostConfirm({
          title: 'ייבוא תבניות',
          content: `נמצאו ${incoming.length} תבניות (${additions} חדשות, ${replacements} מחליפות קיימות). להמשיך?`,
        });
        if (!confirmed) return;

        const byId = new Map((State.settings.customTemplates || []).map((t) => [t.id, t]));
        for (const t of incoming) byId.set(t.id, t);
        State.settings.customTemplates = Array.from(byId.values());
        State.persistSettings();
        window.MZ.Reminders.refreshSoon();
        H.hostToast(`יובאו ${incoming.length} תבניות`, 'success');
        window.MZ.App.go('plans');
      } catch (e) {
        H.hostToast('שגיאת ייבוא: ' + e.message, 'error');
      }
    };
    input.click();
  }

  // ---------- DOM helpers ----------
  function labelRow(label, control) {
    return H.el('label', { class: 'field', style: { display: 'block', marginBottom: '8px' } },
      H.el('span', { style: { display: 'block', fontSize: '0.85em', opacity: '0.75', marginBottom: '4px' } }, label),
      control,
    );
  }

  function numRow(label, value, min, max, onChange) {
    const input = H.el('input', {
      type: 'number', class: 'num-input',
      min: String(min), max: String(max), value: String(value),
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

  window.MZ.Views.Plans = { render: renderPlans };
})();
