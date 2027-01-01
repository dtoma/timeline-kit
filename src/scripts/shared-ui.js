/**
 * Shared client utilities for index.html, permalink pages, and widget.html.
 * Exposes window.TimelineKitUI with formatting, aggregation, and popover helpers.
 */
(function () {
  function escHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatMetric(value, format, unit, locale) {
    const loc = locale || 'en-US';
    if (value === null || value === undefined) return '—';
    if (format === 'currency_eur') {
      return new Intl.NumberFormat(loc, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(value);
    }
    if (format === 'currency_usd') {
      return new Intl.NumberFormat(loc, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
    }
    if (format === 'percent') {
      const num = new Intl.NumberFormat(loc, { maximumFractionDigits: 1 }).format(value);
      const pct = loc.startsWith('fr') ? `${num} %` : `${num}%`;
      return unit ? `${pct} ${unit}` : pct;
    }
    if (format === 'compact') {
      const num = new Intl.NumberFormat(loc, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
      return unit ? `${num} ${unit}` : num;
    }
    const num = new Intl.NumberFormat(loc).format(value);
    return unit ? `${num} ${unit}` : num;
  }

  function aggregateMetric(entries, metricDef) {
    const key = metricDef.key;
    const agg = metricDef.aggregation;
    if (agg === 'count') return entries.length;
    if (agg === 'sum') {
      return entries.reduce((acc, e) => acc + (typeof e.metrics?.[key] === 'number' ? e.metrics[key] : 0), 0);
    }
    if (agg === 'max') {
      return entries.reduce((acc, e) => Math.max(acc, typeof e.metrics?.[key] === 'number' ? e.metrics[key] : 0), 0);
    }
    if (agg === 'latest') {
      let best = null;
      for (const e of entries) {
        if (typeof e.metrics?.[key] !== 'number') continue;
        if (!best || e.date.localeCompare(best.date) > 0 || (e.date === best.date && e.id.localeCompare(best.id) > 0)) {
          best = e;
        }
      }
      return best ? best.metrics[key] : null;
    }
    return 0;
  }

  function formatShortDate(iso, locale) {
    const p = String(iso || '').split('-').map(Number);
    if (!p[0]) return '';
    if (p.length === 1) return iso;
    const d = new Date(Date.UTC(p[0], (p[1] || 1) - 1, p[2] || 1));
    return new Intl.DateTimeFormat(locale || 'fr-FR', {
      day: p[2] ? '2-digit' : undefined,
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(d);
  }

  function openPopover(anchor, title, body, url) {
    const pop = document.getElementById('info-popover');
    if (!pop) return;
    const titleEl = document.getElementById('popover-title');
    const bodyEl = document.getElementById('popover-body');
    const linkEl = document.getElementById('popover-link');

    if (titleEl) titleEl.textContent = title || '';
    if (bodyEl) bodyEl.textContent = body || '';
    if (linkEl) {
      if (url) {
        linkEl.href = url;
        linkEl.hidden = false;
      } else {
        linkEl.hidden = true;
      }
    }
    pop.hidden = false;

    const r = anchor.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    const left = Math.min(Math.max(12, r.left), window.innerWidth - pr.width - 12);
    const fitsBelow = r.bottom + pr.height + 16 < window.innerHeight;
    const top = fitsBelow ? r.bottom + 8 : Math.max(12, r.top - pr.height - 8);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  function closePopover() {
    const pop = document.getElementById('info-popover');
    if (pop) pop.hidden = true;
  }

  function bindPopovers() {
    document.getElementById('popover-close')?.addEventListener('click', closePopover);
    document.addEventListener('click', (e) => {
      const glossaryBtn = e.target.closest('.glossary-term');
      if (glossaryBtn) {
        e.stopPropagation();
        openPopover(glossaryBtn, glossaryBtn.dataset.term, glossaryBtn.dataset.definition, glossaryBtn.dataset.url || '');
        return;
      }
      const infoBtn = e.target.closest('[data-disclaimer]');
      if (infoBtn) {
        e.stopPropagation();
        openPopover(infoBtn, infoBtn.dataset.disclaimerTitle, infoBtn.dataset.disclaimer, '');
        return;
      }
      if (!e.target.closest('#info-popover')) closePopover();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closePopover();
    });
  }

  window.TimelineKitUI = {
    escHtml,
    formatMetric,
    aggregateMetric,
    formatShortDate,
    openPopover,
    closePopover,
    bindPopovers,
  };
})();
