/**
 * TimelineKit Interactive Client Controller (uses window.TimelineKitUI).
 * Hydrates pre-rendered static timeline HTML for instant search, filtering,
 * live scoreboard recalculation (including evolving latest/percent metrics),
 * URL query sync, narrative threads bar, modals, and theme toggle.
 */
(function () {
  const dataEl = document.getElementById('timeline-data');
  const UI = window.TimelineKitUI;
  if (!dataEl || !UI) return;

  const DATA = JSON.parse(dataEl.textContent);
  const LOCALE = DATA.config.locale || 'fr-FR';

  const state = {
    q: '',
    facets: {},
    entity: '',
    year: '',
    thread: '',
    sort: DATA.config.defaultSort || 'desc',
  };

  const searchInput = document.getElementById('search-input');
  const yearSelect = document.getElementById('filter-year');
  const sortToggle = document.getElementById('sort-toggle');
  const copyFilterBtn = document.getElementById('copy-filter-link');
  const activeFiltersEl = document.getElementById('active-filters');
  const resultsSummaryEl = document.getElementById('results-summary');
  const threadBannerEl = document.getElementById('thread-banner');
  const threadBannerTitle = document.getElementById('thread-banner-title');
  const threadBannerClose = document.getElementById('thread-banner-close');
  const spineEl = document.getElementById('timeline-spine');
  const emptyStateEl = document.getElementById('empty-state');
  const resetEmptyBtn = document.getElementById('reset-empty-btn');
  const toastEl = document.getElementById('toast');

  const facetSelects = Array.from(document.querySelectorAll('[data-facet-select]'));
  const threadQuickBtns = Array.from(document.querySelectorAll('[data-thread-pill]'));
  const entryRowsById = new Map();
  document.querySelectorAll('.timeline-row[data-entry-id]').forEach((el) => {
    entryRowsById.set(el.dataset.entryId, el);
  });

  let toastTimer = null;
  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2400);
  }

  function readStateFromUrl() {
    const params = new URLSearchParams(window.location.search);
    state.q = params.get('q') || '';
    state.entity = params.get('entity') || '';
    state.year = params.get('year') || '';
    state.thread = params.get('thread') || '';
    const sortParam = params.get('sort');
    state.sort = sortParam === 'asc' || sortParam === 'desc' ? sortParam : DATA.config.defaultSort || 'desc';

    state.facets = {};
    DATA.fields.facets.forEach((f) => {
      const v = params.get(f.key);
      if (v) state.facets[f.key] = v;
    });
  }

  function writeStateToUrl() {
    const params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.entity) params.set('entity', state.entity);
    if (state.year) params.set('year', state.year);
    if (state.thread) params.set('thread', state.thread);
    if (state.sort !== (DATA.config.defaultSort || 'desc')) params.set('sort', state.sort);
    Object.entries(state.facets).forEach(([k, v]) => {
      if (v) params.set(k, v);
    });
    const qs = params.toString();
    window.history.replaceState(null, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
  }

  function syncControlsToState() {
    if (searchInput) searchInput.value = state.q;
    if (yearSelect) yearSelect.value = state.year;
    facetSelects.forEach((sel) => {
      sel.value = state.facets[sel.dataset.facetSelect] || '';
    });
    threadQuickBtns.forEach((btn) => {
      const active = state.thread === btn.dataset.threadPill;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    if (sortToggle) {
      sortToggle.textContent = state.sort === 'desc' ? '↓ Plus récents' : '↑ Chronologique';
      sortToggle.setAttribute('aria-pressed', String(state.sort === 'asc'));
    }
  }

  function isAnyFilterActive() {
    return Boolean(state.q || state.entity || state.year || state.thread || Object.values(state.facets).some(Boolean));
  }

  function matchesEntry(entry) {
    if (state.thread && entry.threadId !== state.thread) return false;
    if (state.entity && entry.entity !== state.entity) return false;
    if (state.year && !entry.date.startsWith(state.year)) return false;

    for (const [facetKey, requiredVal] of Object.entries(state.facets)) {
      if (!requiredVal) continue;
      if (!(entry.facets[facetKey] || []).includes(requiredVal)) return false;
    }

    if (state.q) {
      const needle = state.q.toLowerCase();
      const haystack = [
        entry.title,
        entry.entity || '',
        entry.summaryMd,
        entry.threadLabel || '',
        ...Object.values(entry.facets).flat(),
        ...entry.sources.map((s) => `${s.title} ${s.publisher || ''}`),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(needle)) return false;
    }
    return true;
  }

  function updateScoreboard(visibleEntries) {
    const filtered = isAnyFilterActive();
    DATA.fields.metrics
      .filter((m) => m.showInScoreboard)
      .forEach((m) => {
        const val = UI.aggregateMetric(visibleEntries, m);
        const el = document.querySelector(`[data-scoreboard-metric="${m.key}"]`);
        if (el) {
          el.textContent = UI.formatMetric(val, m.format, m.unit, LOCALE);
          el.classList.toggle('is-filtered', filtered);
        }
      });
  }

  function renderActiveChips(visibleCount) {
    if (!activeFiltersEl) return;
    activeFiltersEl.innerHTML = '';

    const chips = [];
    if (state.q) chips.push({ label: `Recherche : "${state.q}"`, clear: () => (state.q = '') });
    if (state.entity) chips.push({ label: `Acteur : ${state.entity}`, clear: () => (state.entity = '') });
    if (state.year) chips.push({ label: `Année : ${state.year}`, clear: () => (state.year = '') });
    if (state.thread) {
      const t = DATA.threads.find((x) => x.id === state.thread);
      chips.push({ label: `Dossier : ${t ? t.label : state.thread}`, clear: () => (state.thread = '') });
    }
    DATA.fields.facets.forEach((f) => {
      if (state.facets[f.key]) {
        chips.push({ label: `${f.label} : ${state.facets[f.key]}`, clear: () => delete state.facets[f.key] });
      }
    });

    chips.forEach((ch) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'filter-chip';
      btn.innerHTML = '<span></span><span aria-hidden="true">×</span>';
      btn.firstChild.textContent = ch.label;
      btn.addEventListener('click', () => {
        ch.clear();
        applyAndRender();
      });
      activeFiltersEl.appendChild(btn);
    });

    if (chips.length > 1) {
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'btn btn-sm';
      resetBtn.textContent = 'Tout effacer';
      resetBtn.addEventListener('click', resetAllFilters);
      activeFiltersEl.appendChild(resetBtn);
    }

    activeFiltersEl.hidden = chips.length === 0;
    if (resultsSummaryEl) {
      const total = DATA.entries.length;
      resultsSummaryEl.textContent =
        visibleCount === total
          ? `${total} événement${total > 1 ? 's' : ''}`
          : `${visibleCount} sur ${total} événements`;
    }
  }

  function renderTimeline(visibleEntries) {
    if (!spineEl) return;

    if (threadBannerEl) {
      if (state.thread) {
        const t = DATA.threads.find((x) => x.id === state.thread);
        threadBannerTitle.textContent = t ? `${t.label} (${visibleEntries.length} événements)` : state.thread;
        threadBannerEl.hidden = false;
      } else {
        threadBannerEl.hidden = true;
      }
    }

    spineEl.innerHTML = '';
    if (visibleEntries.length === 0) {
      if (emptyStateEl) emptyStateEl.hidden = false;
      return;
    }
    if (emptyStateEl) emptyStateEl.hidden = true;

    const frag = document.createDocumentFragment();
    let currentYear = null;
    visibleEntries.forEach((entry, idx) => {
      const year = entry.date.slice(0, 4);
      if (year !== currentYear) {
        currentYear = year;
        const marker = document.createElement('div');
        marker.className = 'year-marker';
        marker.innerHTML = `<span>${year}</span>`;
        frag.appendChild(marker);
      }
      const rowEl = entryRowsById.get(entry.id);
      if (rowEl) {
        rowEl.dataset.side = idx % 2 === 0 ? 'left' : 'right';
        frag.appendChild(rowEl);
      }
    });
    spineEl.appendChild(frag);
  }

  function applyAndRender() {
    syncControlsToState();
    writeStateToUrl();

    const sortDir = state.thread ? 'asc' : state.sort;
    const visible = DATA.entries.filter(matchesEntry).sort((a, b) => {
      const cmp = a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
      return sortDir === 'desc' ? -cmp : cmp;
    });

    updateScoreboard(visible);
    renderActiveChips(visible.length);
    renderTimeline(visible);
  }

  function resetAllFilters() {
    state.q = '';
    state.entity = '';
    state.year = '';
    state.thread = '';
    state.facets = {};
    applyAndRender();
  }

  searchInput?.addEventListener('input', (e) => {
    state.q = e.target.value.trim();
    applyAndRender();
  });
  yearSelect?.addEventListener('change', (e) => {
    state.year = e.target.value;
    applyAndRender();
  });
  facetSelects.forEach((sel) => {
    sel.addEventListener('change', (e) => {
      const key = sel.dataset.facetSelect;
      if (e.target.value) state.facets[key] = e.target.value;
      else delete state.facets[key];
      applyAndRender();
    });
  });
  sortToggle?.addEventListener('click', () => {
    state.sort = state.sort === 'desc' ? 'asc' : 'desc';
    applyAndRender();
  });
  copyFilterBtn?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast('Lien de cette vue copié dans le presse-papiers');
    } catch {
      showToast('Copiez l’URL depuis la barre d’adresse');
    }
  });
  threadBannerClose?.addEventListener('click', () => {
    state.thread = '';
    applyAndRender();
  });
  resetEmptyBtn?.addEventListener('click', resetAllFilters);

  // Card & top Fils narratifs click delegation
  document.addEventListener('click', (e) => {
    const entityBtn = e.target.closest('[data-filter-entity]');
    if (entityBtn) {
      state.entity = state.entity === entityBtn.dataset.filterEntity ? '' : entityBtn.dataset.filterEntity;
      applyAndRender();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const facetBtn = e.target.closest('[data-filter-facet]');
    if (facetBtn) {
      const key = facetBtn.dataset.filterFacet;
      const val = facetBtn.dataset.filterValue;
      if (state.facets[key] === val) delete state.facets[key];
      else state.facets[key] = val;
      applyAndRender();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const threadBtn = e.target.closest('[data-filter-thread]');
    if (threadBtn) {
      const tid = threadBtn.dataset.filterThread;
      state.thread = state.thread === tid && threadBtn.hasAttribute('data-thread-pill') ? '' : tid;
      applyAndRender();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
      e.preventDefault();
      searchInput?.focus();
    } else if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop').forEach((m) => (m.hidden = true));
    }
  });

  // Modals
  document.querySelectorAll('[data-open-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const modal = document.getElementById(btn.dataset.openModal);
      if (modal) modal.hidden = false;
    });
  });
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const modal = btn.closest('.modal-backdrop');
      if (modal) modal.hidden = true;
    });
  });
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.hidden = true;
    });
  });
  document.getElementById('copy-embed-code')?.addEventListener('click', async () => {
    const code = document.getElementById('embed-snippet-code')?.textContent || '';
    try {
      await navigator.clipboard.writeText(code);
      showToast('Code d’intégration Ghost copié');
    } catch {
      showToast('Sélectionnez et copiez le code manuellement');
    }
  });

  // Theme toggle
  const themeBtn = document.getElementById('theme-toggle');
  function applyTheme(mode) {
    document.documentElement.setAttribute('data-theme', mode);
    try {
      localStorage.setItem('timelinekit-theme', mode);
    } catch {}
    if (themeBtn) themeBtn.textContent = mode === 'dark' ? '☀ Mode papier' : '☾ Mode nuit';
  }
  try {
    const saved = localStorage.getItem('timelinekit-theme');
    if (saved === 'dark' || saved === 'light') applyTheme(saved);
  } catch {}
  themeBtn?.addEventListener('click', () => {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  UI.bindPopovers();
  readStateFromUrl();
  applyAndRender();
})();
