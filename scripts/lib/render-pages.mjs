/**
 * Page & feed renderers: clean, pure-editorial index.html (no search/filter toolbar),
 * per-entry Open Graph permalink pages, and RSS 2.0 XML.
 */

import { escHtml, escXml, formatMetric, renderMarkdown, stripMarkdownPlain } from './format.mjs';
import { accentStyleTag, fontsHeadTags, renderEntryCard, renderPopoverHtml } from './render-card.mjs';

export function buildIndexHtml(timeline, { hubUrl = '' } = {}) {
  const { config, metrics, entries, stats } = timeline;
  const locale = config.locale || 'en-US';
  const updatedStr = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(timeline.generatedAt));

  const siteBase = (config.siteUrl || 'https://timelines.dpmt.blog').replace(/\/+$/, '');
  const embedSnippet = `<div data-timeline-widget data-limit="${config.widgetDefaultLimit || 5}"></div>\n<script async src="${siteBase}/embed.js"></script>`;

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

  let currentYear = null;
  const spineHtml = entries
    .map((entry, idx) => {
      const y = entry.date.slice(0, 4);
      const marker = y !== currentYear ? ((currentYear = y), `<div class="year-marker"><span>${y}</span></div>`) : '';
      const side = idx % 2 === 0 ? 'left' : 'right';
      const isLedger = entry.cardKind === 'ledger';
      const statusAttr = entry.ledger?.status ? ` data-ledger-status="${escHtml(entry.ledger.status)}"` : '';
      return `${marker}<div class="timeline-row${entry.highlight ? ' is-highlight' : ''}${isLedger ? ' is-ledger' : ''}" data-entry-id="${escHtml(entry.id)}" data-side="${side}"${statusAttr}>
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
  <nav class="dateline-bar" aria-label="Timeline navigation and tools">
    <div class="container dateline-inner">
      <div class="dateline-meta">
        ${hubUrl ? `<a class="dateline-link" href="${escHtml(hubUrl)}">← All timelines</a><span aria-hidden="true">·</span>` : ''}
        <span>Updated ${escHtml(updatedStr)}</span>
        ${stats.dateRange.earliest ? `<span aria-hidden="true">·</span><span>${escHtml(stats.dateRange.earliest.slice(0, 4))}–${escHtml(stats.dateRange.latest.slice(0, 4))}</span>` : ''}
      </div>
      <div class="dateline-actions">
        <button type="button" class="dateline-link" data-open-modal="about-modal">About</button>
        <button type="button" class="dateline-link" data-open-modal="embed-modal">Embed</button>
        <a class="dateline-link" href="rss.xml">RSS</a>
        <a class="dateline-link" href="timeline.json">JSON</a>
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
        <button type="button" class="thesis-more" data-open-modal="about-modal">Key studies &amp; methodology →</button>
      </div>
      <div class="entry-body thesis-body">
        ${renderMarkdown(config.thesisMd, timeline.glossary)}
      </div>
    </aside>`
        : ''
    }
    <section class="timeline-stage" aria-label="Timeline events">
      <div id="timeline-spine" class="timeline-spine">
        ${spineHtml}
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
        <a href="timeline.json">JSON</a>
        <a href="widget.html">Widget</a>
      </div>
    </div>
  </footer>

  ${renderPopoverHtml()}

  <dialog id="about-modal" class="modal" aria-labelledby="about-modal-title">
    <div class="modal-head">
      <h2 id="about-modal-title">About &amp; methodology</h2>
      <button type="button" class="popover-close" data-close-modal aria-label="Close">×</button>
    </div>
    <div class="entry-body">
      ${config.aboutMd ? renderMarkdown(config.aboutMd) : ''}
      ${config.methodologyMd ? `<h3 style="font-family:var(--font-serif);margin-top:18px;">Methodology</h3>${renderMarkdown(config.methodologyMd)}` : ''}
    </div>
  </dialog>

  <dialog id="embed-modal" class="modal" aria-labelledby="embed-modal-title">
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
  </dialog>

  <div id="toast" class="toast" role="status" aria-live="polite" hidden></div>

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
  <nav class="dateline-bar" aria-label="Entry navigation and tools">
    <div class="container dateline-inner">
      <a class="dateline-link" href="../../"><strong>${escHtml(config.title)}</strong></a>
      <div class="dateline-actions">
        <a class="dateline-link" href="../../rss.xml">RSS</a>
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
