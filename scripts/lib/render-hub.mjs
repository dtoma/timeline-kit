/**
 * Minimalist Broadsheet Hub Directory Page Renderer (public/index.html)
 */

import { escHtml, formatMetric, renderMarkdown } from './format.mjs';
import { fontsHeadTags } from './render-card.mjs';

function renderHubCard({ slug, timeline }, defaultLocale, headingTag = 'h2') {
  const { config, metrics, stats } = timeline;
  const loc = config.locale || defaultLocale;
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
        <${headingTag} class="hub-card-title"><a href="${escHtml(slug)}/">${escHtml(config.title)}</a></${headingTag}>
        ${config.subtitle ? `<p class="hub-card-sub">${escHtml(config.subtitle)}</p>` : ''}
        ${metricsHtml ? `<div class="hub-stats">${metricsHtml}</div>` : ''}
        <div class="hub-card-actions">
          <a class="btn btn-accent btn-sm" href="${escHtml(slug)}/" style="text-decoration:none;">Open timeline →</a>
        </div>
      </article>`;
}

export function buildHubHtml(siteConfig, builtTimelines) {
  const title = siteConfig.title || 'Investigative Timelines';
  const subtitle = siteConfig.subtitle || 'Source-backed, chronological trackers published with TimelineKit.';
  const locale = siteConfig.locale || 'en-US';
  const collections = Array.isArray(siteConfig.collections) ? siteConfig.collections : [];

  let mainContentHtml = '';
  if (collections.length > 0) {
    const bySlug = new Map(builtTimelines.map((item) => [item.slug, item]));
    const assigned = new Set();
    const sections = [];

    for (const col of collections) {
      const items = (col.slugs || []).map((slug) => bySlug.get(slug)).filter(Boolean);
      for (const item of items) assigned.add(item.slug);
      if (items.length === 0) continue;
      const colId = col.id || 'group';
      const countLabel = `${items.length} ${items.length === 1 ? 'timeline' : 'timelines'}`;
      const synthesisHtml = col.synthesisMd
        ? `\n      <div class="hub-synthesis">${renderMarkdown(col.synthesisMd)}</div>`
        : '';
      sections.push(`<section class="hub-section" id="collection-${escHtml(colId)}" aria-labelledby="heading-${escHtml(colId)}">
      <div class="hub-section-header">
        <span class="hub-section-kicker">${escHtml(countLabel)}</span>
        <h2 id="heading-${escHtml(colId)}" class="hub-section-title">${escHtml(col.title || colId)}</h2>
        ${col.subtitle ? `<p class="hub-section-sub">${escHtml(col.subtitle)}</p>` : ''}
      </div>${synthesisHtml}
      <div class="hub-grid">
        ${items.map((item) => renderHubCard(item, locale, 'h3')).join('\n        ')}
      </div>
    </section>`);
    }

    const leftovers = builtTimelines.filter((item) => !assigned.has(item.slug));
    if (leftovers.length > 0) {
      const countLabel = `${leftovers.length} ${leftovers.length === 1 ? 'timeline' : 'timelines'}`;
      sections.push(`<section class="hub-section" id="collection-other" aria-labelledby="heading-other">
      <div class="hub-section-header">
        <span class="hub-section-kicker">${escHtml(countLabel)}</span>
        <h2 id="heading-other" class="hub-section-title">Other Timelines</h2>
      </div>
      <div class="hub-grid">
        ${leftovers.map((item) => renderHubCard(item, locale, 'h3')).join('\n        ')}
      </div>
    </section>`);
    }

    mainContentHtml = sections.join('\n\n    ');
  } else {
    mainContentHtml = `<section class="hub-grid" aria-label="Published timelines">
      ${builtTimelines.map((item) => renderHubCard(item, locale, 'h2')).join('\n      ')}
    </section>`;
  }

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
    ${mainContentHtml}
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
