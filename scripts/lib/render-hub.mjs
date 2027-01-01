/**
 * Minimalist Broadsheet Hub Directory Page Renderer (public/index.html)
 */

import { escHtml, formatMetric } from './format.mjs';
import { fontsHeadTags } from './render-card.mjs';

export function buildHubHtml(siteConfig, builtTimelines) {
  const title = siteConfig.title || 'Investigative Timelines';
  const subtitle = siteConfig.subtitle || 'Source-backed, chronological trackers published with TimelineKit.';
  const locale = siteConfig.locale || 'en-US';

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
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to main content</a>
  <nav class="dateline-bar" aria-label="Directory tools">
    <div class="container dateline-inner">
      <div class="dateline-meta"></div>
      <div class="dateline-actions">
        <button type="button" class="dateline-link" id="theme-toggle">☾ Dark mode</button>
      </div>
    </div>
  </nav>

  <header class="masthead">
    <div class="container">
      <h1>${escHtml(title)}</h1>
      <p class="masthead-subtitle">${escHtml(subtitle)}</p>
    </div>
  </header>

  <main id="main-content" class="container">
    <section class="hub-grid" aria-label="Published timelines">
      ${cardsHtml}
    </section>
  </main>

  <script src="assets/shared-ui.js" defer></script>
  <script>
    window.addEventListener('DOMContentLoaded', function () {
      if (window.TimelineKitUI) window.TimelineKitUI.initPage();
    });
  </script>
</body>
</html>
`;
}
