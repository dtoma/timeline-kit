/**
 * Broadsheet Hub Directory Page Renderer (public/index.html)
 * Lists all timelines built from timelines/<slug>/ with live scoreboard stats,
 * date spans, and direct links to each timeline, RSS feed, and Ghost widget.
 */

import { escHtml, formatMetric } from './format.mjs';
import { fontsHeadTags } from './render-card.mjs';

export function buildHubHtml(siteConfig, builtTimelines) {
  const title = siteConfig.title || 'Investigative Timelines';
  const subtitle =
    siteConfig.subtitle ||
    'Source-backed, chronological trackers published with TimelineKit.';
  const locale = siteConfig.locale || 'en-US';
  const updatedStr = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date());

  const cardsHtml = builtTimelines
    .map(({ slug, timeline }) => {
      const { config, metrics, stats } = timeline;
      const loc = config.locale || locale;
      const span =
        stats.dateRange.earliest && stats.dateRange.latest
          ? `${stats.dateRange.earliest.slice(0, 4)}–${stats.dateRange.latest.slice(0, 4)}`
          : '';
      const metricsHtml = (metrics || [])
        .filter((m) => m.showInScoreboard)
        .map(
          (m) => `<div class="hub-stat">
            <span class="hub-stat-label">${escHtml(m.label)}</span>
            <strong class="hub-stat-value">${escHtml(formatMetric(stats.metrics[m.key], m.format, m.unit, loc))}</strong>
          </div>`
        )
        .join('');

      return `<article class="hub-card" style="--card-accent: ${escHtml(config.accentColor || '#8B1E1E')};">
        <div class="hub-card-meta">
          <span>/${escHtml(slug)}/</span>
          ${span ? `<span>${escHtml(span)}</span>` : ''}
        </div>
        <h2 class="hub-card-title"><a href="${escHtml(slug)}/">${escHtml(config.title)}</a></h2>
        ${config.subtitle ? `<p class="hub-card-sub">${escHtml(config.subtitle)}</p>` : ''}
        ${metricsHtml ? `<div class="hub-stats">${metricsHtml}</div>` : ''}
        <div class="hub-card-actions">
          <a class="btn btn-accent btn-sm" href="${escHtml(slug)}/" style="text-decoration:none;">Open timeline →</a>
          <a class="dateline-link" href="${escHtml(slug)}/widget.html">Widget</a>
          <a class="dateline-link" href="${escHtml(slug)}/rss.xml">RSS</a>
          <a class="dateline-link" href="${escHtml(slug)}/timeline.json">JSON</a>
        </div>
      </article>`;
    })
    .join('\n      ');

  return `<!DOCTYPE html>
<html lang="${escHtml(locale.slice(0, 2))}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escHtml(title)}</title>
  <meta name="description" content="${escHtml(subtitle)}" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${escHtml(title)}" />
  <meta property="og:description" content="${escHtml(subtitle)}" />
  ${fontsHeadTags()}
  <link rel="stylesheet" href="assets/theme.css" />
  <style>
    .hub-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
      gap: 24px;
      padding: 40px 0 72px;
    }
    .hub-card {
      background: var(--surface);
      border: 1px solid var(--rule);
      border-top: 3px solid var(--card-accent, var(--accent));
      padding: 22px 24px 20px;
      box-shadow: var(--shadow-card);
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .hub-card-meta {
      display: flex;
      justify-content: space-between;
      font-family: var(--font-mono);
      font-size: 11.5px;
      color: var(--ink-muted);
    }
    .hub-card-title {
      font-family: var(--font-serif);
      font-size: 1.5rem;
      line-height: 1.2;
      margin: 0;
    }
    .hub-card-title a { color: var(--ink); text-decoration: none; }
    .hub-card-title a:hover { color: var(--card-accent, var(--accent)); }
    .hub-card-sub {
      margin: 0;
      font-size: 14.5px;
      color: var(--ink-secondary);
      flex: 1;
    }
    .hub-stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
      gap: 10px;
      padding: 12px 0;
      border-top: 1px solid var(--rule);
      border-bottom: 1px solid var(--rule);
    }
    .hub-stat { display: flex; flex-direction: column; gap: 2px; }
    .hub-stat-label {
      font-family: var(--font-mono);
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--ink-muted);
    }
    .hub-stat-value {
      font-family: var(--font-serif);
      font-size: 1.2rem;
      font-variant-numeric: tabular-nums;
      color: var(--ink);
    }
    .hub-card-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      font-family: var(--font-mono);
      font-size: 12px;
    }
    .hub-card-actions .btn-accent {
      background: var(--card-accent, var(--accent));
      border-color: var(--card-accent, var(--accent));
    }
  </style>
</head>
<body>
  <div class="dateline-bar">
    <div class="container dateline-inner">
      <div class="dateline-meta">
        <span>${builtTimelines.length} published timeline${builtTimelines.length === 1 ? '' : 's'}</span>
        <span aria-hidden="true">·</span>
        <span>Updated ${escHtml(updatedStr)}</span>
      </div>
      <div class="dateline-actions">
        <a class="dateline-link" href="timelines.json">Directory JSON</a>
        <button type="button" class="dateline-link" id="theme-toggle">☾ Dark mode</button>
      </div>
    </div>
  </div>

  <header class="masthead">
    <div class="container">
      <p class="masthead-kicker">TimelineKit Directory</p>
      <h1>${escHtml(title)}</h1>
      <p class="masthead-subtitle">${escHtml(subtitle)}</p>
    </div>
  </header>

  <main class="container">
    <section class="hub-grid" aria-label="Published timelines">
      ${cardsHtml}
    </section>
  </main>

  <footer class="site-footer">
    <div class="container footer-inner">
      <div>
        <strong>${escHtml(title)}</strong>
        ${siteConfig.authorName ? ` — By ${siteConfig.authorUrl ? `<a href="${escHtml(siteConfig.authorUrl)}" target="_blank" rel="noopener noreferrer">${escHtml(siteConfig.authorName)}</a>` : escHtml(siteConfig.authorName)}` : ''}
      </div>
      <div class="footer-links">
        <a href="timelines.json">timelines.json</a>
      </div>
    </div>
  </footer>

  <script>
    (function () {
      const btn = document.getElementById('theme-toggle');
      function apply(mode) {
        document.documentElement.setAttribute('data-theme', mode);
        try { localStorage.setItem('timelinekit-theme', mode); } catch {}
        if (btn) btn.textContent = mode === 'dark' ? '☀ Paper mode' : '☾ Dark mode';
      }
      try { const s = localStorage.getItem('timelinekit-theme'); if (s === 'dark' || s === 'light') apply(s); } catch {}
      btn?.addEventListener('click', () => apply(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'));
    })();
  </script>
</body>
</html>
`;
}
