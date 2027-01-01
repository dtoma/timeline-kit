/**
 * Shared client utilities for index.html, permalink pages, and widget.html.
 * Exposes window.TimelineKitUI with formatting, popover, modal, and theme helpers.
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

  function formatShortDate(iso, locale) {
    const p = String(iso || '').split('-').map(Number);
    if (!p[0]) return '';
    if (p.length === 1) return iso;
    const d = new Date(Date.UTC(p[0], (p[1] || 1) - 1, p[2] || 1));
    return new Intl.DateTimeFormat(locale || 'en-US', {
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

  let toastTimer = null;
  function showToast(msg) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, 2400);
  }

  function initThemeToggle() {
    const btn = document.getElementById('theme-toggle');
    function apply(mode) {
      document.documentElement.setAttribute('data-theme', mode);
      try {
        localStorage.setItem('timelinekit-theme', mode);
      } catch {}
      if (btn) btn.textContent = mode === 'dark' ? '☀ Paper mode' : '☾ Dark mode';
    }
    try {
      const saved = localStorage.getItem('timelinekit-theme');
      if (saved === 'dark' || saved === 'light') apply(saved);
    } catch {}
    btn?.addEventListener('click', () => {
      apply(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    });
  }

  function initModals() {
    function closeAll() {
      document.querySelectorAll('.modal-backdrop').forEach((m) => {
        m.hidden = true;
      });
    }
    document.addEventListener('click', (e) => {
      const openBtn = e.target.closest('[data-open-modal]');
      if (openBtn) {
        const target = document.getElementById(openBtn.dataset.openModal);
        if (target) target.hidden = false;
        return;
      }
      if (e.target.closest('[data-close-modal]') || e.target.classList.contains('modal-backdrop')) {
        closeAll();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAll();
    });
  }

  function initCopyEmbed() {
    const btn = document.getElementById('copy-embed-code');
    const code = document.getElementById('embed-snippet-code');
    if (!btn || !code) return;
    btn.addEventListener('click', async () => {
      const text = code.textContent || '';
      try {
        await navigator.clipboard.writeText(text);
        showToast('Ghost embed snippet copied');
      } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand('copy');
          showToast('Ghost embed snippet copied');
        } catch {}
        ta.remove();
      }
    });
  }

  function initPage() {
    bindPopovers();
    initThemeToggle();
    initModals();
    initCopyEmbed();
  }

  window.TimelineKitUI = {
    escHtml,
    formatMetric,
    formatShortDate,
    openPopover,
    closePopover,
    bindPopovers,
    initPage,
  };
})();
