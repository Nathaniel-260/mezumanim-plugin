/* ============================================================
   reader-link.js — Otzaria reader integration
   • context menu item for "add to mezumanim"
   • reader.selection_changed → optional quick add
   • reader.current_ref_changed → suggest review if matching unit
   • library autocomplete (findBooks)
   • highlights
   ============================================================ */
window.MZ = window.MZ || {};

(() => {
  const H = window.MZ.H;
  const State = window.MZ.State;
  const Engine = window.MZ.Engine;

  const ReaderLink = {};

  // ---------- Context menu ----------
  ReaderLink.registerContextMenu = async () => {
    if (!State.has('reader.context_menu')) return;
    await H.tryCall('reader.addContextMenuItem', {
      id: 'mz-add-unit',
      label: 'הוסף ליחידות המזומנים',
      icon: 'book_clock_24_regular',
    });
  };

  ReaderLink.handleContextMenuClick = async (data) => {
    if (data?.itemId !== 'mz-add-unit') return;
    const selected = (data.selectedText || '').trim();
    const title = selected.slice(0, 70) || data.currentRef || 'יחידה חדשה';
    // IMPORTANT: do NOT put the selected text into `summary` — summary is the
    // user-written תמצית-שבתמצית, not the source text. We keep the selection
    // as a quote inside the editor so the user can write a real summary from it.
    const sourceQuote = selected
      ? `> ${selected.split('\n').join('\n> ')}\n\n_כתוב כאן את הסיכום שלך (תמצית שבתמצית)._`
      : '';
    const u = Engine.createUnit({
      title,
      book: data.currentBookId || data.currentBook || '',
      ref: data.currentRef || '',
      summary: sourceQuote,
    });
    State.units.push(u);
    State.markChanged(); // sync — queues write + refresh in background

    if (State.settings.highlightInReader && State.has('reader.highlight') && data.currentBookId) {
      await H.tryCall('reader.setHighlight', {
        bookId: data.currentBookId,
        index: data.currentIndex,
        label: 'מזומנים',
      });
    }
    H.hostToast(`נוסף: ${u.title} — כתוב סיכום קצר`, 'success');
    // Open the editor so the user immediately writes a real summary.
    if (window.MZ?.Views?.UnitEditor?.open) {
      window.MZ.Views.UnitEditor.open(u.id);
    }
  };

  // ---------- Open in reader ----------
  /**
   * Open the unit's source in the reader. Falls back to a library search if
   * the stored `bookId` looks like a Hebrew display name rather than an ID
   * (common when the user typed the name manually instead of selecting from
   * the autocomplete).
   */
  ReaderLink.openInReader = async (unit) => {
    if (!State.has('reader.open')) {
      H.hostToast('אין הרשאת פתיחת ספרים', 'error');
      return;
    }
    let bookId = unit.source?.book;
    if (!bookId) {
      H.hostToast('ליחידה זו אין ספר מקושר', 'error');
      return;
    }

    // First attempt with the stored value.
    let ok = unit.source.ref
      ? await H.tryCall('reader.openBookAtRef', { bookId, ref: unit.source.ref })
      : await H.tryCall('reader.openBook', { bookId });

    // Fallback: if open failed AND the bookId contains Hebrew, try library search.
    if (ok === null && /[֐-׿]/.test(bookId) && State.has('library.books.read')) {
      const hits = await H.tryCall('library.findBooks', { query: bookId, limit: 1 });
      const resolvedId = Array.isArray(hits) && hits[0]?.bookId;
      if (resolvedId) {
        bookId = resolvedId;
        ok = unit.source.ref
          ? await H.tryCall('reader.openBookAtRef', { bookId, ref: unit.source.ref })
          : await H.tryCall('reader.openBook', { bookId });
        // Persist the corrected id so future opens don't need the fallback.
        if (ok !== null) {
          unit.source.book = bookId;
          State.markChanged();
        }
      }
    }

    if (ok === null) {
      H.hostToast('שגיאה בפתיחת הספר', 'error');
    } else if (State.has('navigation.write')) {
      H.tryCall('navigation.goTo', { target: 'reading' });
    }
  };

  // ---------- Current location tracking ----------
  /**
   * When the user is reading in Otzaria, find a unit whose source matches,
   * and (if due) suggest reviewing it.
   */
  ReaderLink.onCurrentRefChanged = (loc) => {
    State.currentReaderRef = loc;
    if (!State.settings.showSuggestionBanner) return;

    const bookId = loc?.currentBookId;
    const ref = loc?.currentRef;
    if (!bookId) return;

    const match = State.units.find((u) => {
      if (u.phase === Engine.Phases.ARCHIVED) return false;
      if ((u.source?.book || '') !== bookId) return false;
      if (ref && u.source?.ref && u.source.ref !== ref) return false;
      return true;
    });

    State.emit('reader-location-changed', { match, location: loc });
  };

  // ---------- Library autocomplete ----------
  ReaderLink.searchBooks = async (query) => {
    if (!State.has('library.books.read')) return [];
    if (!query || query.length < 2) return [];
    const data = await H.tryCall('library.findBooks', { query, limit: 8 });
    return Array.isArray(data) ? data : [];
  };

  ReaderLink.listRecentBooks = async () => {
    if (!State.has('library.books.read')) return [];
    const data = await H.tryCall('library.listRecentBooks');
    return Array.isArray(data) ? data.slice(0, 8) : [];
  };

  // ---------- Highlights cleanup on unit delete/archive ----------
  ReaderLink.clearHighlightsForUnit = async (unit) => {
    if (!State.has('reader.highlight')) return;
    const bookId = unit?.source?.book;
    if (!bookId) return;
    // We don't track indexes per unit; safest is leaving manual highlights alone.
    // No-op for now — users can clear manually.
  };

  window.MZ.ReaderLink = ReaderLink;
})();
