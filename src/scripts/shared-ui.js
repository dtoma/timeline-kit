/**
 * Minimal client UI helpers for hub, timelines, permalinks, and Ghost widgets:
 * glossary/disclaimer popovers, native <dialog> modals, dark mode toggle, and copy-embed.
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

  function openPopover(anchor, title, body, url) {
    const pop = document.getElementById('info-popover');
    if (!pop) return;
    const titleEl = document.getElementById('popover-title');
    const bodyEl = document.getElementById('popover-body');
    const linkEl = document.getElementById('popover-link');

    if (titleEl) titleEl.textContent = title || '';
    if (bodyEl) bodyEl.textContent = body || '';
    if (linkEl) {
      linkEl.hidden = !url;
      if (url) linkEl.href = url;
    }
    pop.hidden = false;

    const r = anchor.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    const left = Math.min(Math.max(12, r.left), window.innerWidth - pr.width - 12);
    const fitsBelow = r.bottom + pr.height + 16 < window.innerHeight;
    pop.style.left = `${left}px`;
    pop.style.top = `${fitsBelow ? r.bottom + 8 : Math.max(12, r.top - pr.height - 8)}px`;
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
    document.addEventListener('click', (e) => {
      const openBtn = e.target.closest('[data-open-modal]');
      if (openBtn) {
        const dialog = document.getElementById(openBtn.dataset.openModal);
        if (dialog && typeof dialog.showModal === 'function') dialog.showModal();
        return;
      }
      const closeBtn = e.target.closest('[data-close-modal]');
      if (closeBtn) {
        closeBtn.closest('dialog')?.close();
        return;
      }
      if (e.target.tagName === 'DIALOG') {
        const r = e.target.getBoundingClientRect();
        const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        if (!inside) e.target.close();
      }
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
        showToast('Copy failed — select snippet manually');
      }
    });
  }

  function initPage() {
    bindPopovers();
    initThemeToggle();
    initModals();
    initCopyEmbed();
  }

  window.TimelineKitUI = { escHtml, openPopover, closePopover, bindPopovers, initPage };
})();
