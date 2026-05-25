/* ============================================================
   views/unit-editor.js — overlay form for create / edit unit
   ============================================================ */
window.MZ = window.MZ || {};
window.MZ.Views = window.MZ.Views || {};

(() => {
  const H = window.MZ.H;
  const State = window.MZ.State;
  const Engine = window.MZ.Engine;
  const ReaderLink = window.MZ.ReaderLink;

  let bookSuggestController = null;
  let dirty = false; // tracks unsaved edits in the open overlay

  /** Apply current form fields to the unit in memory + queue a write.
   *  Sync — write goes to the background queue (see store.js). */
  function applyFields({ silent = true } = {}) {
    if (!State.editingUnitId) return false; // new units must use explicit save()
    const u = State.findUnit(State.editingUnitId);
    if (!u) return false;
    const title = H.$('#fieldTitle').value.trim();
    if (!title) return false; // don't autosave empty titles
    u.title = title;
    u.source = { ...(u.source || {}), book: H.$('#fieldBook').value.trim(), ref: H.$('#fieldRef').value.trim() };
    u.summary = H.$('#fieldSummary').value;
    u.tags = H.$('#fieldTags').value.split(',').map((s) => s.trim()).filter(Boolean);
    u.updatedAt = H.todayISO();
    State.markChanged();
    if (!silent) H.hostToast('נשמר אוטומטית', 'success');
    return true;
  }

  // Snappy autosave — 300ms is fast enough to feel "live" but still coalesces a typing burst.
  const scheduleAutoSave = H.debounce(() => {
    if (!dirty) return;
    if (applyFields({ silent: true })) dirty = false;
  }, 300);

  function markDirty() { dirty = true; scheduleAutoSave(); }

  function open(unitId) {
    // Defensive: ensure no other overlay covers us
    H.$('#reviewOverlay').hidden = true;
    document.body.style.overflow = '';
    dirty = false; // reset on every open

    State.editingUnitId = unitId;
    const u = unitId ? State.findUnit(unitId) : null;

    H.$('#unitTitle').textContent = u ? 'עריכת יחידה' : 'יחידה חדשה';
    H.$('#fieldTitle').value = u?.title || '';
    H.$('#fieldBook').value = u?.source?.book || '';
    H.$('#fieldRef').value = u?.source?.ref || '';
    H.$('#fieldTags').value = (u?.tags || []).join(', ');
    H.$('#fieldSummary').value = u?.summary || '';
    updateSummaryCount();

    paintPhaseLine(u);
    paintEventList(u);

    H.$('#unitDelete').hidden = !u;
    H.$('#unitArchive').hidden = !u || u.phase === Engine.Phases.ARCHIVED;
    H.$('#unitOpenInReader').hidden = !(u && u.source?.book);
    H.$('#manualPhase').hidden = !u;

    // Mid-cycle picker — only for new units (existing ones use the phase picker)
    paintMidCyclePicker(!u);

    // Show overlay
    H.$('#scrim').hidden = false;
    H.$('#unitOverlay').hidden = false;

    setTimeout(() => H.$('#fieldTitle').focus(), 100);
  }

  function paintMidCyclePicker(visible) {
    const block = H.$('#midCycleBlock');
    if (!block) return;
    block.hidden = !visible;
    if (!visible) return;
    block.open = false;
    const sel = H.$('#fieldStartPhase');
    if (sel) {
      sel.innerHTML = '';
      for (const p of Engine.PHASE_ORDER) {
        const o = H.el('option', { value: p }, Engine.PHASE_LABELS[p]);
        sel.appendChild(o);
      }
      sel.value = Engine.Phases.NEW;
    }
    const step = H.$('#fieldStartStep');
    if (step) step.value = '0';
  }

  function close() {
    // Flush any pending autosave before tearing down — sync queue write,
    // doesn't block UI. The store's lifecycle hooks (beforeunload etc.)
    // handle the final disk write.
    if (dirty && State.editingUnitId) {
      applyFields({ silent: true });
      dirty = false;
    }
    H.$('#scrim').hidden = true;
    H.$('#unitOverlay').hidden = true;
    H.$('#bookSuggest').hidden = true;
    H.$('#phasePicker').hidden = true;
    State.editingUnitId = null;
    if (State.activeRoute === 'onboarding') {
      window.MZ.App.go('today');
    }
  }

  function paintPhaseLine(u) {
    const phaseBadge = H.$('#phaseBadge');
    const nextBadge = H.$('#nextDueBadge');
    if (u) {
      phaseBadge.className = 'badge phase-' + u.phase;
      phaseBadge.textContent = Engine.PHASE_LABELS[u.phase];
      nextBadge.textContent = H.formatDueShort(u.nextDue);
    } else {
      phaseBadge.className = 'badge phase-new';
      phaseBadge.textContent = 'חדש';
      nextBadge.textContent = 'היום';
    }
  }

  function paintEventList(u) {
    const list = H.$('#eventList');
    list.innerHTML = '';
    if (!u || !(u.events || []).length) {
      list.appendChild(H.el('li', { style: { opacity: '0.6' } }, 'אין חזרות עדיין'));
      return;
    }
    const RATING_ICON = { forgot: 'arrowClockwise', hard: 'subtract', ok: 'checkmark', skip: 'skipNext' };
    const RATING_LABEL = { forgot: 'שכחתי', hard: 'בקושי', ok: 'ידעתי', skip: 'אחר־כך' };
    for (const ev of [...u.events].reverse().slice(0, 30)) {
      const sec = ev.seconds ? ` (${ev.seconds}שנ׳)` : '';
      list.appendChild(H.el('li', {},
        H.el('span', {}, ev.date),
        H.el('span', {
          class: 'event-rating',
          html: H.iconSvg(RATING_ICON[ev.rating] || 'skipNext') + ' ' + (RATING_LABEL[ev.rating] || ev.rating) + sec,
        }),
      ));
    }
  }

  function updateSummaryCount() {
    const ta = H.$('#fieldSummary');
    const el = H.$('#summaryCount');
    if (el && ta) {
      const len = (ta.value || '').length;
      const words = (ta.value || '').trim().split(/\s+/).filter(Boolean).length;
      el.textContent = `${len} תווים · ${words} מילים`;
    }
  }

  function save() {
    const title = H.$('#fieldTitle').value.trim();
    if (!title) { H.hostToast('יש להזין שם יחידה', 'error'); H.$('#fieldTitle').focus(); return; }

    const book = H.$('#fieldBook').value.trim();
    const ref = H.$('#fieldRef').value.trim();
    const summary = H.$('#fieldSummary').value;
    const tags = H.$('#fieldTags').value.split(',').map((s) => s.trim()).filter(Boolean);

    if (State.editingUnitId) {
      const u = State.findUnit(State.editingUnitId);
      if (u) {
        u.title = title;
        u.source = { ...(u.source || {}), book, ref };
        u.summary = summary;
        u.tags = tags;
        u.updatedAt = H.todayISO();
      }
    } else {
      // Honor "mid-cycle" picker so the user can register a unit they've
      // already been studying (e.g. "אני אוחז ב־DAILY צעד 4").
      const midOpen = H.$('#midCycleBlock')?.open;
      const initPhase = midOpen ? H.$('#fieldStartPhase')?.value : undefined;
      const initStep = midOpen ? parseInt(H.$('#fieldStartStep')?.value, 10) : undefined;
      const u = Engine.createUnit({
        title, book, ref, tags, summary,
        phase: initPhase,
        phaseStep: Number.isFinite(initStep) ? initStep : undefined,
        settings: State.settings,
      });
      State.units.push(u);
      State.editingUnitId = u.id;
    }
    dirty = false;
    State.markChanged();        // queues write + schedules refresh
    close();
    window.MZ.App.go(State.activeRoute);
    H.hostToast('נשמר', 'success');
  }

  async function del() {
    if (!State.editingUnitId) return;
    const confirmed = await H.hostConfirm({
      title: 'מחיקת יחידה',
      content: 'היחידה והיומן שלה יימחקו לצמיתות.',
      subtitle: 'לא ניתן לשחזר.',
      danger: true,
    });
    if (!confirmed) return;
    State.removeUnit(State.editingUnitId);
    State.markChanged();
    close();
    window.MZ.App.go(State.activeRoute);
    H.hostToast('היחידה נמחקה', 'success');
  }

  async function archive() {
    if (!State.editingUnitId) return;
    const u = State.findUnit(State.editingUnitId);
    if (!u) return;
    const updated = Engine.manualSetPhase(u, Engine.Phases.ARCHIVED);
    State.replaceUnit(updated);
    State.markChanged();
    close();
    window.MZ.App.go(State.activeRoute);
    H.hostToast('הועברה לארכיון', 'success');
  }

  async function openInReader() {
    const u = State.editingUnitId ? State.findUnit(State.editingUnitId) : null;
    if (!u) return;
    await ReaderLink.openInReader(u);
  }

  function openPhasePicker() {
    if (!State.editingUnitId) return;
    const u = State.findUnit(State.editingUnitId);
    if (!u) return;
    const list = H.$('#phaseOptions');
    list.innerHTML = '';
    const all = [...Engine.PHASE_ORDER, Engine.Phases.ARCHIVED];
    for (const p of all) {
      const isCurrent = p === u.phase;
      const opt = H.el('div', { class: 'phase-option' + (isCurrent ? ' current' : '') },
        H.el('span', { class: 'badge phase-' + p }, Engine.PHASE_LABELS[p]),
        H.el('span', { class: 'description' }, Engine.PHASE_DESCRIPTIONS[p] || ''),
      );
      if (!isCurrent) {
        opt.style.cursor = 'pointer';
        opt.onclick = () => {
          const updated = Engine.manualSetPhase(u, p, { settings: State.settings });
          State.replaceUnit(updated);
          State.markChanged();
          H.$('#phasePicker').hidden = true;
          paintPhaseLine(updated);
          H.hostToast('השלב עודכן', 'success');
        };
      }
      list.appendChild(opt);
    }
    H.$('#phasePicker').hidden = false;
  }

  // Session-level cache for getBookMetadata responses, keyed by bookId.
  // The bridge's `findBooks` returns only {bookId, title} — to surface the
  // category path we need a second RPC per book. Caching across keystrokes
  // means each book is fetched at most once per session.
  const bookMetaCache = new Map();

  function normalizePath(v) {
    if (!v) return '';
    if (Array.isArray(v)) return v.filter(Boolean).join(' / ');
    return String(v).replace(/[/\\]+/g, ' / ').replace(/\s+\/\s+/g, ' / ').trim();
  }

  // ---------- Book autocomplete ----------
  async function onBookInput() {
    const popup = H.$('#bookSuggest');
    const input = H.$('#fieldBook');
    const q = input.value.trim();
    if (q.length < 2) { popup.hidden = true; return; }

    if (bookSuggestController) bookSuggestController.aborted = true;
    const me = { aborted: false };
    bookSuggestController = me;

    const rawBooks = await ReaderLink.searchBooks(q);
    if (me.aborted) return;
    if (!rawBooks.length) { popup.hidden = true; return; }

    // Deduplicate by bookId. The otzaria bridge uses `book.title` as bookId
    // and resolves all lookups (openBook, getBookMetadata) via firstWhere on
    // that title — so when two books share a title we can neither tell them
    // apart nor open the second one. Showing both is misleading; collapse
    // to one entry per bookId until the host gains a unique-id API.
    const seenIds = new Set();
    const books = [];
    for (const b of rawBooks) {
      const id = b.bookId || b.title || '';
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);
      books.push(b);
    }

    // First paint: render the list immediately with whatever findBooks gave
    // us, so the user sees suggestions without waiting for enrichment.
    const items = books.map((b) => {
      const title = b.title || b.bookId || '—';
      const item = H.el('div', { class: 'combo-item' },
        H.el('div', { class: 'combo-item-title' }, title),
        H.el('div', { class: 'combo-item-path' }, ''),
      );
      item.dataset.bookId = b.bookId || '';
      item.onmousedown = (e) => {
        e.preventDefault();
        input.value = b.bookId;
        popup.hidden = true;
      };
      // If the bridge already supplied a path/topics inline, show it now.
      let path = normalizePath(b.categoryPath) || normalizePath(b.topics);
      if (!path && b.author) path = String(b.author).trim();
      if (path) item.querySelector('.combo-item-path').textContent = path;
      return { item, book: b };
    });
    popup.innerHTML = '';
    for (const { item } of items) popup.appendChild(item);
    popup.hidden = false;

    // Second paint: enrich each item with library.getBookMetadata so the
    // category path / topics line populates even when findBooks returned
    // only {bookId, title}. We dedupe by bookId — duplicate-titled books
    // share a bookId in otzaria, so calling once is enough.
    const uniqueIds = [...new Set(items.map((x) => x.book.bookId).filter(Boolean))];
    await Promise.all(uniqueIds.map(async (id) => {
      if (!bookMetaCache.has(id)) {
        const meta = await H.tryCall('library.getBookMetadata', { bookId: id });
        bookMetaCache.set(id, meta || {});
      }
    }));
    if (me.aborted) return;

    for (const { item, book } of items) {
      const meta = bookMetaCache.get(book.bookId) || {};
      // Prefer richer fields from getBookMetadata; fall back to what findBooks
      // already supplied, then to author as last-resort discriminator.
      let path = normalizePath(meta.categoryPath)
              || normalizePath(meta.topics)
              || normalizePath(book.categoryPath)
              || normalizePath(book.topics);
      if (!path) path = (meta.author || book.author || '').toString().trim();
      const pathEl = item.querySelector('.combo-item-path');
      if (path) {
        pathEl.textContent = path;
        pathEl.style.display = '';
      } else {
        pathEl.style.display = 'none';
      }
    }
  }

  function wire() {
    H.$('#unitClose').onclick = close;
    H.$('#unitSave').onclick = save;
    H.$('#unitDelete').onclick = del;
    H.$('#unitArchive').onclick = archive;
    H.$('#unitOpenInReader').onclick = openInReader;
    H.$('#scrim').onclick = () => {
      // Close whichever overlay is open
      if (!H.$('#phasePicker').hidden) {
        H.$('#phasePicker').hidden = true;
        return;
      }
      close();
    };
    H.$('#manualPhase').onclick = openPhasePicker;
    H.$('#phasePickClose').onclick = () => { H.$('#phasePicker').hidden = true; };

    // Mark dirty + queue autosave on any field change
    H.$('#fieldTitle').addEventListener('input', markDirty);
    H.$('#fieldRef').addEventListener('input', markDirty);
    H.$('#fieldTags').addEventListener('input', markDirty);
    H.$('#fieldSummary').addEventListener('input', () => {
      updateSummaryCount();
      markDirty();
    });
    const debouncedBookInput = H.debounce(onBookInput, 200);
    H.$('#fieldBook').addEventListener('input', () => {
      markDirty();
      debouncedBookInput();
    });
    H.$('#fieldBook').addEventListener('blur', () => {
      setTimeout(() => { H.$('#bookSuggest').hidden = true; }, 200);
    });

    document.addEventListener('keydown', (e) => {
      if (H.$('#unitOverlay').hidden) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save();
    });
  }

  window.MZ.Views.UnitEditor = { open, close, wire };
})();
