/**
 * Page & feed renderers: index.html (with top Story threads bar & optional Hub back-link),
 * per-entry Open Graph permalink pages, and RSS 2.0 XML.
 */

import { escHtml, escXml, formatDate, formatMetric, renderMarkdown, stripMarkdownPlain } from './format.mjs';
import { accentStyleTag, fontsHeadTags, renderEntryCard, renderPopoverHtml } from './render-card.mjs';

export function buildIndexHtml(timeline, { hubUrl = '' } = {}) {
  const { config, fields, entries, threads, stats } = timeline;
  const locale = config.locale || 'en-US';
  const updatedStr = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(timeline.generatedAt));

  const siteBase = (config.siteUrl || 'https://timelines.example.com').replace(/\/+$/, '');
  const embedSnippet = `<div data-timeline-widget data-limit="${config.widgetDefaultLimit || 5}"></div>\n<script async src="${siteBase}/embed.js"></script>`;

  const scoreboardHtml = fields.metrics
    .filter((m) => m.showInScoreboard)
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
    .join('\n      ');

  const facetSelectsHtml = fields.facets
    .map((f) => {
      const counts = stats.facetCounts[f.key] || {};
      const ordered = f.allowedValues.length > 0 ? f.allowedValues.filter((v) => counts[v] > 0) : Object.keys(counts).sort();
      const extra = Object.keys(counts).filter((v) => !ordered.includes(v));
      const options = [...ordered, ...extra]
        .map((v) => `<option value="${escHtml(v)}">${escHtml(v)} (${counts[v] || 0})</option>`)
        .join('');
      return `<select class="filter-select" aria-label="Filter by ${escHtml(f.label)}" data-facet-select="${escHtml(f.key)}">
        <option value="">${escHtml(f.label)}: All</option>
        ${options}
      </select>`;
    })
    .join('\n        ');

  const years = [...new Set(entries.map((e) => e.date.slice(0, 4)))].sort((a, b) => b.localeCompare(a));
  const yearOptions = years.map((y) => `<option value="${y}">${y}</option>`).join('');

  const multiEntryThreads = (threads || []).filter((t) => t.entryIds.length > 1);
  const threadsBarHtml =
    multiEntryThreads.length > 0
      ? `<nav class="threads-strip" aria-label="Story threads">
      <span class="threads-strip-label">Story threads:</span>
      ${multiEntryThreads
        .map(
          (t) =>
            `<button type="button" class="thread-quick-btn" data-filter-thread="${escHtml(t.id)}" data-thread-pill="${escHtml(t.id)}">${escHtml(t.label)} (${t.entryIds.length})</button>`
        )
        .join('\n      ')}
    </nav>`
      : '';

  let currentYear = null;
  const spineHtml = entries
    .map((entry, idx) => {
      const y = entry.date.slice(0, 4);
      const marker = y !== currentYear ? ((currentYear = y), `<div class="year-marker"><span>${y}</span></div>`) : '';
      const side = idx % 2 === 0 ? 'left' : 'right';
      return `${marker}<div class="timeline-row${entry.highlight ? ' is-highlight' : ''}" data-entry-id="${escHtml(entry.id)}" data-side="${side}">
        ${renderEntryCard(entry, timeline, { basePath: '' })}
      </div>`;
    })
    .join('\n      ');

  const embeddedJson = JSON.stringify(timeline).replace(/<\/script/gi, '<\\/script');
  const sortLabel = config.defaultSort === 'asc' ? '↑ Chronological' : '↓ Newest first';
  const sortPressed = config.defaultSort === 'asc' ? 'true' : 'false';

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
  <div class="dateline-bar">
    <div class="container dateline-inner">
      <div class="dateline-meta">
        ${hubUrl ? `<a class="dateline-link" href="${escHtml(hubUrl)}">← All timelines</a><span aria-hidden="true">·</span>` : ''}
        <span>Documented edition</span>
        <span aria-hidden="true">·</span>
        <span>Updated ${escHtml(updatedStr)}</span>
        ${stats.dateRange.earliest ? `<span aria-hidden="true">·</span><span>${escHtml(stats.dateRange.earliest.slice(0, 4))}–${escHtml(stats.dateRange.latest.slice(0, 4))}</span>` : ''}
      </div>
      <div class="dateline-actions">
        <button type="button" class="dateline-link" data-open-modal="about-modal">About &amp; methodology</button>
        <button type="button" class="dateline-link" data-open-modal="embed-modal">Embed (Ghost)</button>
        <a class="dateline-link" href="rss.xml">RSS</a>
        <a class="dateline-link" href="timeline.json">JSON</a>
        <button type="button" class="dateline-link" id="theme-toggle">☾ Dark mode</button>
      </div>
    </div>
  </div>

  <header class="masthead">
    <div class="container">
      <p class="masthead-kicker">Source-backed investigative timeline</p>
      <h1>${escHtml(config.title)}</h1>
      ${config.subtitle ? `<p class="masthead-subtitle">${escHtml(config.subtitle)}</p>` : ''}
    </div>
  </header>

  <section class="scoreboard" aria-label="Tracked indicators">
    <div class="container scoreboard-grid">
      ${scoreboardHtml}
    </div>
  </section>

  <div class="toolbar-wrap">
    <div class="container toolbar">
      <div class="toolbar-row">
        <div class="search-box">
          <span class="search-icon" aria-hidden="true">⌕</span>
          <label for="search-input" class="sr-only">Search timeline</label>
          <input id="search-input" type="search" placeholder="Search events, actors, or sources…" autocomplete="off" />
          <span class="search-kbd" aria-hidden="true">/</span>
        </div>
        ${facetSelectsHtml}
        <select id="filter-year" class="filter-select" aria-label="Filter by year">
          <option value="">Year: All</option>
          ${yearOptions}
        </select>
        <button type="button" id="sort-toggle" class="btn" aria-pressed="${sortPressed}">${sortLabel}</button>
        <button type="button" id="copy-filter-link" class="btn" title="Copy shareable link to this filtered view">Copy link</button>
      </div>
      <div class="toolbar-row">
        <div id="active-filters" class="active-filters" hidden></div>
        <span id="results-summary" class="results-summary">${entries.length} event${entries.length === 1 ? '' : 's'}</span>
      </div>
    </div>
  </div>

  <main class="container">
    ${threadsBarHtml}
    <div id="thread-banner" class="thread-banner" hidden>
      <div>
        <div class="thread-banner-kicker">Chronological story thread</div>
        <div id="thread-banner-title" class="thread-banner-title"></div>
      </div>
      <button type="button" id="thread-banner-close" class="btn btn-sm">← Back to full timeline</button>
    </div>

    <section class="timeline-stage" aria-label="Timeline events">
      <div id="timeline-spine" class="timeline-spine">
        ${spineHtml}
      </div>
      <div id="empty-state" class="empty-state" hidden>
        <h2>No events match these filters</h2>
        <p>Try broadening your search or clearing one of the active filters.</p>
        <button type="button" id="reset-empty-btn" class="btn btn-accent">Reset filters</button>
      </div>
    </section>
  </main>

  <footer class="site-footer">
    <div class="container footer-inner">
      <div>
        <strong>${escHtml(config.title)}</strong>
        ${config.authorName ? ` — By ${config.authorUrl ? `<a href="${escHtml(config.authorUrl)}" target="_blank" rel="noopener noreferrer">${escHtml(config.authorName)}</a>` : escHtml(config.authorName)}` : ''}
      </div>
      <div class="footer-links">
        ${hubUrl ? `<a href="${escHtml(hubUrl)}">All timelines</a>` : ''}
        <a href="rss.xml">RSS feed</a>
        <a href="timeline.json">Open data (JSON)</a>
        <a href="widget.html">Widget preview</a>
      </div>
    </div>
  </footer>

  ${renderPopoverHtml()}

  <div id="about-modal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="about-modal-title" hidden>
    <div class="modal">
      <div class="modal-head">
        <h2 id="about-modal-title">About &amp; methodology</h2>
        <button type="button" class="popover-close" data-close-modal aria-label="Close">×</button>
      </div>
      <div class="entry-body">
        ${config.aboutMd ? renderMarkdown(config.aboutMd) : ''}
        ${config.methodologyMd ? `<h3 style="font-family:var(--font-serif);margin-top:18px;">Scoreboard methodology</h3>${renderMarkdown(config.methodologyMd)}` : ''}
      </div>
    </div>
  </div>

  <div id="embed-modal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="embed-modal-title" hidden>
    <div class="modal">
      <div class="modal-head">
        <h2 id="embed-modal-title">Embed on Ghost or any website</h2>
        <button type="button" class="popover-close" data-close-modal aria-label="Close">×</button>
      </div>
      <div class="entry-body">
        <p>Insert an <strong>HTML</strong> card in your Ghost post or page and paste the snippet below. The widget resizes automatically and updates whenever you publish.</p>
        <pre id="embed-snippet-code" class="code-block">${escHtml(embedSnippet)}</pre>
        <p style="margin-top:12px;">Optional attributes on the <code>&lt;div&gt;</code>: <code>data-limit="3"</code> (number of events), <code>data-theme="dark"</code> (dark theme), <code>data-compact="1"</code> (compact mode without excerpts).</p>
        <div style="display:flex;gap:10px;margin-top:16px;">
          <button type="button" id="copy-embed-code" class="btn btn-accent">Copy snippet</button>
          <a class="btn" href="widget.html" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">Open widget preview</a>
        </div>
      </div>
    </div>
  </div>

  <div id="toast" class="toast" role="status" aria-live="polite" hidden></div>

  <script id="timeline-data" type="application/json">${embeddedJson}</script>
  <script src="assets/shared-ui.js" defer></script>
  <script src="assets/timeline-app.js" defer></script>
</body>
</html>
`;
}

export function buildEntryPermalinkHtml(entry, timeline) {
  const { config, threads, entries } = timeline;
  const locale = config.locale || 'en-US';
  const siteBase = (config.siteUrl || '').replace(/\/+$/, '');
  const canonicalUrl = siteBase ? `${siteBase}/e/${encodeURIComponent(entry.id)}/` : '';
  const plainDesc = stripMarkdownPlain(entry.summaryMd, 200);

  const threadObj = entry.threadId ? threads.find((t) => t.id === entry.threadId) : null;
  const relatedHtml =
    threadObj && threadObj.entryIds.length > 1
      ? `<section class="related-thread-box">
          <h3>Thread: ${escHtml(threadObj.label)}</h3>
          <ul class="related-thread-list">
            ${threadObj.entryIds
              .map((eid) => {
                const sibling = entries.find((x) => x.id === eid);
                if (!sibling) return '';
                const d = formatDate(sibling.date, sibling.datePrecision, locale);
                if (sibling.id === entry.id) {
                  return `<li><strong>${escHtml(d)} — ${escHtml(sibling.title)} (current)</strong></li>`;
                }
                return `<li><a href="../${encodeURIComponent(sibling.id)}/">${escHtml(d)} — ${escHtml(sibling.title)}</a></li>`;
              })
              .join('\n            ')}
          </ul>
        </section>`
      : '';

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
  <div class="dateline-bar">
    <div class="container dateline-inner">
      <a class="dateline-link" href="../../"><strong>${escHtml(config.title)}</strong></a>
      <div class="dateline-actions">
        <a class="dateline-link" href="../../rss.xml">RSS</a>
      </div>
    </div>
  </div>

  <main class="container single-wrap">
    <a class="back-link" href="../../#entry-${escHtml(entry.id)}">← Back to full timeline</a>
    ${renderEntryCard(entry, timeline, { basePath: '../../', isSingle: true })}
    ${relatedHtml}
  </main>

  ${renderPopoverHtml()}
  <script src="../../assets/shared-ui.js" defer></script>
  <script>
    window.addEventListener('DOMContentLoaded', function () {
      if (window.TimelineKitUI) window.TimelineKitUI.bindPopovers();
    });
  </script>
</body>
</html>
`;
}

export function buildRssXml(timeline) {
  const { config, entries } = timeline;
  const siteBase = (config.siteUrl || 'https://timelines.example.com').replace(/\/+$/, '');
  const newestFirst = [...entries].sort((a, b) => -(a.date.localeCompare(b.date) || a.id.localeCompare(b.id)));

  const itemsXml = newestFirst
    .map((e) => {
      const link = `${siteBase}/e/${encodeURIComponent(e.id)}/`;
      const parts = e.date.split('-').map(Number);
      const pubDate = new Date(Date.UTC(parts[0], (parts[1] || 1) - 1, parts[2] || 1)).toUTCString();
      const sourcesList =
        e.sources.length > 0
          ? `<p><strong>Sources:</strong></p><ul>${e.sources
              .map((s) => `<li><a href="${escHtml(s.url)}">${escHtml(s.title)}</a>${s.publisher ? ` (${escHtml(s.publisher)})` : ''}</li>`)
              .join('')}</ul>`
          : '';
      const htmlDesc = `${renderMarkdown(e.summaryMd)}${sourcesList}`;
      return `    <item>
      <title>${escXml(e.title)}</title>
      <link>${escXml(link)}</link>
      <guid isPermaLink="true">${escXml(link)}</guid>
      <pubDate>${escXml(pubDate)}</pubDate>
      <description><![CDATA[${htmlDesc}]]></description>
    </item>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escXml(config.title)}</title>
    <link>${escXml(siteBase)}/</link>
    <description>${escXml(config.subtitle || config.title)}</description>
    <language>${escXml(config.locale || 'en-US')}</language>
    <lastBuildDate>${escXml(new Date(timeline.generatedAt).toUTCString())}</lastBuildDate>
    <atom:link href="${escXml(siteBase)}/rss.xml" rel="self" type="application/rss+xml" />
${itemsXml}
  </channel>
</rss>
`;
}
