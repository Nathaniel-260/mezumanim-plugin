/* ============================================================
   views/review.js — fullscreen review mode + multi-unit "round"
   ============================================================ */
window.MZ = window.MZ || {};
window.MZ.Views = window.MZ.Views || {};

(() => {
  const H = window.MZ.H;
  const State = window.MZ.State;
  const Engine = window.MZ.Engine;

  let timerInterval = null;
  let queue = [];      // unit ids
  let queueIndex = 0;  // current position
  let summaryRevealed = true;
  let finishing = false; // re-entry guard for rating buttons

  function start(unitId) {
    queue = [unitId];
    queueIndex = 0;
    enter();
  }

  function startRound(unitIds) {
    queue = (unitIds || []).filter((id) => {
      const u = State.findUnit(id);
      return u && Engine.isActionable(u);
    });
    queueIndex = 0;
    if (queue.length === 0) {
      H.hostToast('אין יחידות לחזרה בתור', 'info');
      return;
    }
    enter();
  }

  function enter() {
    // Pre-flight: skip non-actionable units before showing overlay
    while (queueIndex < queue.length) {
      const u = State.findUnit(queue[queueIndex]);
      if (u && (u.summary || '').trim()) break;
      queueIndex += 1;
    }
    if (queueIndex >= queue.length) {
      // No actionable unit in queue → open editor on the first one
      const firstId = queue[0];
      if (firstId) {
        const u = State.findUnit(firstId);
        if (u && !(u.summary || '').trim()) {
          H.hostToast('כתוב סיכום קצר לפני שמתחילים חזרות', 'info');
          window.MZ.Views.UnitEditor.open(firstId);
        }
      }
      queue = [];
      queueIndex = 0;
      return;
    }
    H.$('#reviewOverlay').hidden = false;
    document.body.style.overflow = 'hidden';
    paintCurrent();
  }

  function paintCurrent() {
    const id = queue[queueIndex];
    const u = id ? State.findUnit(id) : null;
    if (!u) { close(); return; }

    // No summary → skip in queue, or open editor if it's a solo review.
    if (!(u.summary || '').trim()) {
      if (queue.length > 1 && queueIndex < queue.length - 1) {
        queueIndex += 1;
        paintCurrent();
        return;
      }
      close();
      window.MZ.Views.UnitEditor.open(u.id);
      H.hostToast('כתוב סיכום קצר לפני שמתחילים חזרות', 'info');
      return;
    }

    State.review = { unitId: u.id, startedAt: Date.now() };

    H.$('#reviewTitle').textContent = u.title;

    // Open-in-reader button: shown only when the unit is anchored to a book
    // AND the host gave us the reader.open permission. Otherwise hiding it
    // avoids dead clicks.
    const openBtn = H.$('#reviewOpenSource');
    const hasSource = !!(u.source?.book);
    const canOpen = hasSource && State.has('reader.open');
    if (openBtn) {
      openBtn.hidden = !canOpen;
      openBtn.onclick = canOpen
        ? () => window.MZ.ReaderLink.openInReader(u)
        : null;
    }

    // Progress badge: hide when there's nothing to show
    const progressTxt = queue.length > 1
      ? `${queueIndex + 1} / ${queue.length}`
      : (u.source?.book || '');
    const progressEl = H.$('#reviewProgress');
    progressEl.textContent = progressTxt;
    progressEl.style.display = progressTxt ? '' : 'none';

    // Phase badge: always show (phase always has a label)
    const phaseEl = H.$('#reviewPhase');
    const isShort = Engine.isShortReview(u, H.todayISO(), State.settings);
    const phaseLabel = Engine.PHASE_LABELS[u.phase] || '';
    phaseEl.innerHTML = (isShort ? H.iconSvg('moon') + 'קצרה — ' : '') + H.escapeHtml(phaseLabel);
    phaseEl.className = 'badge phase-' + u.phase + (isShort ? ' short' : '');
    phaseEl.style.display = phaseEl.textContent ? '' : 'none';

    H.$('#reviewContent').innerHTML = H.renderMarkdownLite(u.summary);

    // Self-test mode: blur and show reveal button
    summaryRevealed = !State.settings.selfTestMode;
    const selfEl = H.$('#reviewSelf');
    const contentEl = H.$('#reviewContent');
    if (State.settings.selfTestMode) {
      contentEl.classList.add('hidden-summary');
      selfEl.hidden = false;
    } else {
      contentEl.classList.remove('hidden-summary');
      selfEl.hidden = true;
    }

    // Timer
    if (timerInterval) clearInterval(timerInterval);
    H.$('#reviewTimer').textContent = '00:00';
    timerInterval = setInterval(() => {
      const sec = Math.floor((Date.now() - State.review.startedAt) / 1000);
      H.$('#reviewTimer').textContent =
        String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
    }, 500);
  }

  function reveal() {
    summaryRevealed = true;
    H.$('#reviewContent').classList.remove('hidden-summary');
    H.$('#reviewSelf').hidden = true;
  }

  function close() {
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    H.$('#reviewOverlay').hidden = true;
    document.body.style.overflow = '';
    State.review = null;
    queue = [];
    queueIndex = 0;
    // Make sure the underlying view is fresh (could have changed during review)
    if (window.MZ?.App?.go && State.activeRoute) {
      window.MZ.App.go(State.activeRoute);
    }
  }

  function finish(rating) {
    if (finishing) return; // re-entry guard against rapid double-clicks
    if (!State.review) { close(); return; }
    const u = State.findUnit(State.review.unitId);
    if (!u) { close(); return; }

    // In self-test mode, ratings other than 'skip' require a reveal first
    if (State.settings.selfTestMode && !summaryRevealed && rating !== 'skip') {
      reveal();
      return;
    }

    // Sync hot path — no awaits, UI advances immediately. Persistence is
    // queued to the background write queue (store.js), which auto-flushes
    // within 200ms and is also flushed on app close / visibility change.
    finishing = true;
    const reviewSnapshot = State.review;
    State.review = null;
    try {
      const elapsedSeconds = Math.round((Date.now() - reviewSnapshot.startedAt) / 1000);
      const updated = Engine.applyReview(u, rating, {
        settings: State.settings,
        elapsedSeconds,
      });
      State.replaceUnit(updated);

      if (rating !== 'skip') {
        State.streak = Engine.updateStreak(State.streak);
        State.persistStreak();
        window.MZ.App.paintStreak();
      }
      // Queue write + schedule background refresh; don't re-render the underlying
      // view while the overlay is up — wasted paint cost.
      State.persistUnits();
      window.MZ.Reminders.refreshSoon();

      queueIndex += 1;
      if (queueIndex < queue.length) {
        paintCurrent();
        const next = updated.nextDue ? H.formatDueShort(updated.nextDue) : '—';
        H.toast(`חזרה הבאה: ${next}`, rating === 'forgot' ? 'info' : 'success');
      } else {
        close();
        // After close we DO want the underlying view refreshed (it may show stale data).
        State.emit('units-changed');
        const summary = queue.length > 1
          ? `סיבוב הסתיים: ${queue.length} חזרות`
          : `חזרה הבאה: ${updated.nextDue ? H.formatDueShort(updated.nextDue) : '—'}`;
        H.hostToast(summary, 'success');
      }
    } finally {
      finishing = false;
    }
  }

  function wire() {
    // X = clean exit. No "skip" side effect (was confusing).
    H.$('#reviewClose').onclick = () => close();
    H.$('#revealBtn').onclick = reveal;
    H.$$('.big-btn').forEach((b) => {
      b.addEventListener('click', () => finish(b.dataset.rating));
    });

    document.addEventListener('keydown', (e) => {
      if (H.$('#reviewOverlay').hidden) return;
      if (e.key === 'Escape') { close(); return; }
      if (e.key === ' ' && !summaryRevealed) { e.preventDefault(); reveal(); return; }
      if (e.key === '1') finish('forgot');
      else if (e.key === '2') finish('hard');
      else if (e.key === '3') finish('ok');
      else if (e.key === '4') finish('skip');
    });
  }

  window.MZ.Views.Review = { start, startRound, close, wire };
})();
