/**
 * Page & feed renderers: minimalist broadsheet index.html,
 * per-entry Open Graph permalink pages, and RSS 2.0 XML.
 */

import { escHtml, escXml, formatMetric, renderMarkdown, stripMarkdownPlain } from './format.mjs';
import { accentStyleTag, fontsHeadTags, parseEntityKind, renderEntryCard, renderPopoverHtml } from './render-card.mjs';

export function buildIndexHtml(timeline, { hubUrl = '' } = {}) {
  const { config, metrics, entries, stats } = timeline;
  const locale = config.locale || 'en-US';
  const siteBase = (config.siteUrl || 'https://timelines.dpmt.blog').replace(/\/+$/, '');

  const scoreboardMetrics = (metrics || []).filter((m) => m.showInScoreboard);
  const scoreboardHtml =
    scoreboardMetrics.length > 0
      ? `<section class="scoreboard" aria-label="Tracked indicators">
    <div class="container scoreboard-grid">
      ${scoreboardMetrics
        .map((m) => {
          const val = stats.metrics[m.key];
          const disclaimerBtn = m.disclaimer
            ? `<button type="button" class="info-btn" aria-label="Methodology note: ${escHtml(m.label)}" data-disclaimer-title="${escHtml(m.label)}" data-disclaimer="${escHtml(m.disclaimer)}">i</button>`
            : '';
          return `<div class="scoreboard-item">
        <div class="scoreboard-label-row">
          <span class="scoreboard-label">${escHtml(m.label)}</span>
          ${disclaimerBtn}
        </div>
        <div class="scoreboard-value" data-scoreboard-metric="${escHtml(m.key)}">${escHtml(formatMetric(val, m.format, m.unit, locale))}</div>
      </div>`;
        })
        .join('\n      ')}
    </div>
  </section>`
      : '';

  const drawerHtml =
    config.aboutMd || config.methodologyMd
      ? `<details class="thesis-drawer">
        <summary>Key studies, sources &amp; methodology</summary>
        <div class="entry-body thesis-drawer-body">
          ${config.aboutMd ? renderMarkdown(config.aboutMd) : ''}
          ${config.methodologyMd ? `<h3>Methodology</h3>${renderMarkdown(config.methodologyMd)}` : ''}
        </div>
      </details>`
      : '';

  let currentYear = null;
  const spineHtml = entries
    .map((entry, idx) => {
      const y = entry.date.slice(0, 4);
      const marker = y !== currentYear ? ((currentYear = y), `<div class="year-marker"><span>${y}</span></div>`) : '';
      const side = idx % 2 === 0 ? 'left' : 'right';
      const isLedger = entry.cardKind === 'ledger';
      const parsedKind = parseEntityKind(entry.entity);
      const kindAttr = parsedKind ? ` data-entry-kind="${parsedKind.kind}"` : '';
      const statusAttr = entry.ledger?.status ? ` data-ledger-status="${escHtml(entry.ledger.status)}"` : '';
      return `${marker}<div class="timeline-row${entry.highlight ? ' is-highlight' : ''}${isLedger ? ' is-ledger' : ''}" data-entry-id="${escHtml(entry.id)}" data-side="${side}"${kindAttr}${statusAttr}>
        ${renderEntryCard(entry, timeline, { basePath: '' })}
      </div>`;
    })
    .join('\n      ');

  return `<!DOCTYPE html>
<html lang="${escHtml(locale.slice(0, 2))}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escHtml(config.title)}</title>
  <meta name="description" content="${escHtml(config.subtitle || config.title)}" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${escHtml(config.title)}" />
  <meta property="og:description" content="${escHtml(config.subtitle || config.title)}" />
  ${config.siteUrl ? `<meta property="og:url" content="${escHtml(siteBase)}/" />\n  <link rel="canonical" href="${escHtml(siteBase)}/" />` : ''}
  <link rel="alternate" type="application/rss+xml" title="${escHtml(config.title)} — RSS" href="rss.xml" />
  ${fontsHeadTags()}
  <link rel="stylesheet" href="assets/theme.css" />
  ${accentStyleTag(config.accentColor)}
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to main content</a>
  <nav class="dateline-bar" aria-label="Timeline navigation">
    <div class="container dateline-inner">
      <div class="dateline-meta">
        ${hubUrl ? `<a class="dateline-link" href="${escHtml(hubUrl)}">← All timelines</a>` : ''}
      </div>
      <div class="dateline-actions">
        <button type="button" class="dateline-link" id="theme-toggle">☾ Dark mode</button>
      </div>
    </div>
  </nav>

  <header class="masthead">
    <div class="container">
      <h1>${escHtml(config.title)}</h1>
      ${config.subtitle ? `<p class="masthead-subtitle">${escHtml(config.subtitle)}</p>` : ''}
    </div>
  </header>

  ${scoreboardHtml}

  <main id="main-content" class="container">
    ${
      config.thesisMd
        ? `<aside class="thesis-box" aria-label="Editorial thesis">
      <div class="thesis-head">
        <span class="thesis-kicker">Editorial thesis</span>
      </div>
      <div class="entry-body thesis-body">
        ${renderMarkdown(config.thesisMd, timeline.glossary)}
      </div>
      ${drawerHtml}
    </aside>`
        : ''
    }
    <section class="timeline-stage" aria-label="Timeline events">
      <div id="timeline-spine" class="timeline-spine">
        ${spineHtml}
      </div>
    </section>
  </main>

  ${renderPopoverHtml()}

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

export function buildEntryPermalinkHtml(entry, timeline) {
  const { config } = timeline;
  const locale = config.locale || 'en-US';
  const siteBase = (config.siteUrl || '').replace(/\/+$/, '');
  const canonicalUrl = siteBase ? `${siteBase}/e/${encodeURIComponent(entry.id)}/` : '';
  const plainDesc = stripMarkdownPlain(entry.summaryMd, 200);

  return `<!DOCTYPE html>
<html lang="${escHtml(locale.slice(0, 2))}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escHtml(entry.title)} — ${escHtml(config.title)}</title>
  <meta name="description" content="${escHtml(plainDesc)}" />
  <meta property="og:type" content="article" />
  <meta property="og:title" content="${escHtml(entry.title)}" />
  <meta property="og:description" content="${escHtml(plainDesc)}" />
  <meta property="og:site_name" content="${escHtml(config.title)}" />
  ${canonicalUrl ? `<meta property="og:url" content="${escHtml(canonicalUrl)}" />\n  <link rel="canonical" href="${escHtml(canonicalUrl)}" />` : ''}
  <meta name="twitter:card" content="summary" />
  <meta name="twitter:title" content="${escHtml(entry.title)}" />
  <meta name="twitter:description" content="${escHtml(plainDesc)}" />
  ${fontsHeadTags()}
  <link rel="stylesheet" href="../../assets/theme.css" />
  ${accentStyleTag(config.accentColor)}
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to main content</a>
  <nav class="dateline-bar" aria-label="Entry navigation">
    <div class="container dateline-inner">
      <a class="dateline-link" href="../../"><strong>${escHtml(config.title)}</strong></a>
      <div class="dateline-actions">
        <button type="button" class="dateline-link" id="theme-toggle">☾ Dark mode</button>
      </div>
    </div>
  </nav>

  <main id="main-content" class="container single-wrap">
    <a class="back-link" href="../../#entry-${escHtml(entry.id)}">← Back to full timeline</a>
    ${renderEntryCard(entry, timeline, { basePath: '../../', isSingle: true })}
  </main>

  ${renderPopoverHtml()}
  <script src="../../assets/shared-ui.js" defer></script>
  <script>
    window.addEventListener('DOMContentLoaded', function () {
      if (window.TimelineKitUI) window.TimelineKitUI.initPage();
    });
  </script>
</body>
</html>
`;
}

export function buildRssXml(timeline) {
  const { config, entries } = timeline;
  const siteBase = (config.siteUrl || 'https://timelines.dpmt.blog').replace(/\/+$/, '');
  const newestFirst = [...entries].sort((a, b) => -(a.date.localeCompare(b.date) || a.id.localeCompare(b.id)));

  const itemsXml = newestFirst
    .map((e) => {
      const link = `${siteBase}/e/${encodeURIComponent(e.id)}/`;
      const pubDate = new Date(
        `${e.date.length === 4 ? `${e.date}-01-01` : e.date.length === 7 ? `${e.date}-01` : e.date}T12:00:00Z`
      ).toUTCString();
      const desc = stripMarkdownPlain(e.summaryMd, 420);
      return `    <item>
      <title>${escXml(e.title)}</title>
      <link>${escXml(link)}</link>
      <guid isPermaLink="true">${escXml(link)}</guid>
      <pubDate>${escXml(pubDate)}</pubDate>
      <description>${escXml(desc)}</description>
    </item>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escXml(config.title)}</title>
    <link>${escXml(`${siteBase}/`)}</link>
    <description>${escXml(config.subtitle || config.title)}</description>
    <language>${escXml((config.locale || 'en-US').toLowerCase())}</language>
    <lastBuildDate>${escXml(new Date(timeline.generatedAt).toUTCString())}</lastBuildDate>
    <atom:link href="${escXml(`${siteBase}/rss.xml`)}" rel="self" type="application/rss+xml" />
${itemsXml}
  </channel>
</rss>
`;
}
