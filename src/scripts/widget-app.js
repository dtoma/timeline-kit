/**
 * TimelineKit Ghost Embeddable Widget Renderer (paired with shared-ui.js & widget.css).
 */
(function () {
  const dataEl = document.getElementById('widget-data');
  const rootEl = document.getElementById('widget-root');
  const UI = window.TimelineKitUI;
  if (!dataEl || !rootEl || !UI) return;

  const W = JSON.parse(dataEl.textContent);
  const params = new URLSearchParams(window.location.search);
  const wid = params.get('wid') || '';
  const limit = Math.max(1, Math.min(15, Number(params.get('limit')) || W.defaultLimit || 5));
  const compact = params.get('compact') === '1';

  if (params.get('theme') === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
  }

  const locale = W.locale || 'en-US';
  const siteUrl = String(W.siteUrl || '').replace(/\/+$/, '');
  const linkPrefix =
    window.location.protocol === 'file:'
      ? './'
      : siteUrl && !siteUrl.includes('example.fr') && !siteUrl.includes('example.com')
        ? `${siteUrl}/`
        : './';

  const statsHtml = (W.scoreboard || [])
    .map(
      (s) =>
        `<div class="widget-stat"><div class="widget-stat-label">${UI.escHtml(s.label)}</div><div class="widget-stat-val">${UI.escHtml(UI.formatMetric(s.value, s.format, s.unit, locale))}</div></div>`
    )
    .join('');

  const itemsHtml = (W.latestEntries || [])
    .slice(0, limit)
    .map((e) => {
      const href = `${linkPrefix}e/${encodeURIComponent(e.id)}/`;
      const pm = e.primaryMetric
        ? `<span class="widget-metric-pill">${UI.escHtml(UI.formatMetric(e.primaryMetric.value, e.primaryMetric.format, e.primaryMetric.unit, locale))}</span>`
        : '';
      return `<li class="widget-item">
        <div class="widget-date">${UI.escHtml(UI.formatShortDate(e.date, locale))}</div>
        <div>
          ${e.entity ? `<div class="widget-item-entity">${UI.escHtml(e.entity)}</div>` : ''}
          <div class="widget-item-title"><a href="${UI.escHtml(href)}" target="_blank" rel="noopener noreferrer">${UI.escHtml(e.title)}</a></div>
          ${!compact ? `<p class="widget-item-excerpt">${UI.escHtml(e.excerpt)}</p>` : ''}
          <div class="widget-item-meta">${pm}<span>${e.sourceCount} source${e.sourceCount === 1 ? '' : 's'}</span></div>
        </div>
      </li>`;
    })
    .join('');

  const shownCount = Math.min(limit, (W.latestEntries || []).length);
  rootEl.innerHTML = `
    <div class="widget-head">
      <div>
        <div class="widget-kicker">Live timeline</div>
        <div class="widget-title"><a href="${UI.escHtml(linkPrefix)}" target="_blank" rel="noopener noreferrer">${UI.escHtml(W.title)}</a></div>
      </div>
    </div>
    ${statsHtml ? `<div class="widget-stats">${statsHtml}</div>` : ''}
    <ul class="widget-list">${itemsHtml}</ul>
    <div class="widget-foot">
      <span style="color:var(--ink-muted)">Latest ${shownCount} event${shownCount === 1 ? '' : 's'}</span>
      <a class="widget-cta" href="${UI.escHtml(linkPrefix)}" target="_blank" rel="noopener noreferrer">Explore full timeline →</a>
    </div>
  `;

  function notifyHeight() {
    if (!wid || window.parent === window) return;
    window.parent.postMessage({ type: 'timelinekit:resize', wid, height: document.documentElement.scrollHeight }, '*');
  }
  notifyHeight();
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(notifyHeight).observe(document.body);
  }
  window.addEventListener('load', notifyHeight);
})();
