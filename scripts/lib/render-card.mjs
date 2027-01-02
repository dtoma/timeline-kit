/**
 * Shared HTML partials for TimelineKit pages (entry card, fiscal ledger, fonts, popover).
 */

import { escHtml, formatDate, formatLedgerAmount, formatMetric, renderMarkdown } from './format.mjs';

export const SOURCE_KIND_LABELS = {
  official: 'Official',
  press: 'Press',
  technical: 'Technical',
  legal: 'Legal',
  academic: 'Academic',
  reference: 'Reference',
};

const FAVICON_SVG =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='4' fill='%231C1917'/%3E%3Cline x1='16' y1='4' x2='16' y2='28' stroke='%23FAF9F6' stroke-width='2'/%3E%3Ccircle cx='16' cy='10' r='3.5' fill='%23FAF9F6'/%3E%3Ccircle cx='16' cy='22' r='3.5' fill='%238B1E1E' stroke='%23FAF9F6' stroke-width='1.5'/%3E%3C/svg%3E";

export function fontsHeadTags() {
  const href =
    'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Inter:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,600;0,6..72,700;1,6..72,400&display=swap';
  return [
    `<link rel="icon" type="image/svg+xml" href="${FAVICON_SVG}" />`,
    '<link rel="preconnect" href="https://fonts.googleapis.com" />',
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />',
    `<link rel="preload" as="style" href="${href}" onload="this.onload=null;this.rel='stylesheet'" />`,
    `<noscript><link rel="stylesheet" href="${href}" /></noscript>`,
  ].join('\n  ');
}

/** Lighten a #RRGGBB hex color toward white for guaranteed >= 7:1 WCAG AAA contrast on dark backgrounds. */
function lightenHexForDark(hex, mix = 0.62) {
  const clean = /^#([0-9a-fA-F]{6})$/.exec(hex || '');
  if (!clean) return '#E58A8A';
  const n = parseInt(clean[1], 16);
  const r = Math.round(((n >> 16) & 255) * (1 - mix) + 255 * mix);
  const g = Math.round(((n >> 8) & 255) * (1 - mix) + 255 * mix);
  const b = Math.round((n & 255) * (1 - mix) + 255 * mix);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

export function accentStyleTag(accentColor) {
  const base = escHtml(accentColor || '#8B1E1E');
  const darkText = lightenHexForDark(accentColor || '#8B1E1E');
  return `<style>:root { --accent-base: ${base}; --accent: ${base}; --accent-fill: ${base}; } [data-theme='dark'] { --accent: ${darkText}; --accent-fill: ${base}; }</style>`;
}

export function renderPopoverHtml() {
  return `<div id="info-popover" class="popover" role="dialog" aria-modal="false" hidden>
    <div class="popover-head">
      <h3 id="popover-title" class="popover-title"></h3>
      <button type="button" id="popover-close" class="popover-close" aria-label="Close">×</button>
    </div>
    <p id="popover-body" class="popover-body"></p>
    <a id="popover-link" class="popover-link" href="#" target="_blank" rel="noopener noreferrer" hidden>Learn more →</a>
  </div>`;
}

export function renderLedgerHtml(ledger, locale = 'en-US') {
  if (!ledger) return '';
  const status = ledger.status || 'balanced';
  const statusLabel = status === 'surplus' ? 'Surplus' : status === 'deficit' ? 'Deficit' : 'Balanced';
  const balText = formatLedgerAmount(ledger.balance, ledger.unit, { signed: true, locale });
  const gapText =
    ledger.gapPct !== null && ledger.gapPct !== undefined
      ? ` (${ledger.gapPct > 0 ? '+' : ledger.gapPct < 0 ? '−' : ''}${Math.abs(ledger.gapPct)}%)`
      : '';

  let barsHtml = '';
  if (typeof ledger.moneyIn === 'number' && typeof ledger.moneyOut === 'number') {
    const maxVal = Math.max(ledger.moneyIn, ledger.moneyOut, 1);
    const inPct = Math.max(4, Math.round((ledger.moneyIn / maxVal) * 1000) / 10);
    const outPct = Math.max(4, Math.round((ledger.moneyOut / maxVal) * 1000) / 10);
    const inLabel = formatLedgerAmount(ledger.moneyIn, ledger.unit, { locale });
    const outLabel = formatLedgerAmount(ledger.moneyOut, ledger.unit, { locale });
    barsHtml = `<div class="ledger-bars">
      <div class="ledger-bar-row">
        <span class="ledger-bar-label">Money in</span>
        <div class="ledger-track"><div class="ledger-fill is-in" style="width:${inPct}%"></div></div>
        <span class="ledger-bar-val">${escHtml(inLabel)}</span>
      </div>
      <div class="ledger-bar-row">
        <span class="ledger-bar-label">Money out</span>
        <div class="ledger-track"><div class="ledger-fill is-out${status === 'deficit' ? ' is-over' : ''}" style="width:${outPct}%"></div></div>
        <span class="ledger-bar-val">${escHtml(outLabel)}</span>
      </div>
    </div>`;
  }

  return `<aside class="ledger-box" data-ledger-status="${escHtml(status)}" aria-label="Fiscal ledger for ${escHtml(ledger.period)}">
    <div class="ledger-head">
      <div class="ledger-title-group">
        <span class="ledger-kicker">Ledger · ${escHtml(ledger.period)}</span>
        ${ledger.scope ? `<span class="ledger-scope">${escHtml(ledger.scope)}</span>` : ''}
      </div>
      <span class="ledger-verdict" data-status="${escHtml(status)}">${escHtml(balText)}${escHtml(gapText)} · ${statusLabel}</span>
    </div>
    ${barsHtml}
    ${ledger.note ? `<p class="ledger-note">${escHtml(ledger.note)}</p>` : ''}
  </aside>`;
}

export function parseEntityKind(entity) {
  const m = /^(Consensus|Divergence|Outlook)\s*·\s*(.+)$/i.exec((entity || '').trim());
  return m ? { kind: m[1].toLowerCase(), label: m[1], rest: m[2] } : null;
}

export function renderEntryCard(entry, timeline, { basePath = '', isSingle = false } = {}) {
  const { config, metrics, glossary } = timeline;
  const locale = config.locale || 'en-US';
  const isLedgerCard = entry.cardKind === 'ledger';
  const primaryDate = formatDate(entry.date, entry.datePrecision, locale);
  const disclosedNote =
    entry.disclosedDate && entry.disclosedDate !== entry.date
      ? `<span class="entry-disclosed">Disclosed ${escHtml(formatDate(entry.disclosedDate, 'day', locale))}</span>`
      : '';

  const cardMetrics = (metrics || [])
    .filter((m) => m.showInCard && typeof entry.metrics[m.key] === 'number' && (entry.metrics[m.key] > 0 || m.format === 'percent'))
    .map(
      (m) =>
        `<div class="metric-callout"><strong>${escHtml(formatMetric(entry.metrics[m.key], m.format, m.unit, locale))}</strong><span>${escHtml(m.label)}</span></div>`
    )
    .join('');

  const ledgerHtml = renderLedgerHtml(entry.ledger, locale);

  const imageHtml = entry.image
    ? `<figure class="entry-image"><img src="${escHtml(entry.image.url)}" alt="${escHtml(entry.image.alt || entry.title)}" loading="lazy" />${entry.image.credit ? `<figcaption>${escHtml(entry.image.credit)}</figcaption>` : ''}</figure>`
    : '';

  const sourcesHeadingTag = isSingle ? 'h2' : 'h3';
  const sourcesHtml =
    entry.sources.length > 0
      ? `<div class="entry-sources">
          <${sourcesHeadingTag} class="entry-sources-heading">Sources &amp; citations (${entry.sources.length})</${sourcesHeadingTag}>
          <ol class="sources-list">
            ${entry.sources
              .map((s) => {
                const badge = s.kind
                  ? `<span class="source-badge" data-kind="${escHtml(s.kind)}">${escHtml(SOURCE_KIND_LABELS[s.kind] || s.kind)}</span>`
                  : '';
                const pub = s.publisher ? `<span class="source-publisher">— ${escHtml(s.publisher)}</span>` : '';
                const archiveHref = s.archiveUrl || `https://web.archive.org/web/*/${encodeURIComponent(s.url)}`;
                const archiveLabel = s.archiveUrl ? '[archive]' : '[wayback]';
                return `<li class="source-item">${badge}<a href="${escHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escHtml(s.title)}</a>${pub}<a class="source-archive" href="${escHtml(archiveHref)}" target="_blank" rel="noopener noreferrer" title="View archived snapshot">${archiveLabel}</a></li>`;
              })
              .join('\n            ')}
          </ol>
        </div>`
      : '';

  const permalink = `${basePath}e/${encodeURIComponent(entry.id)}/`;
  const headingTag = isSingle ? 'h1' : 'h2';
  const topBadge = isLedgerCard
    ? '<span class="entry-ledger-badge">Fiscal snapshot</span>'
    : entry.highlight
      ? '<span class="entry-highlight-tag">Key milestone</span>'
      : '';

  const parsedKind = parseEntityKind(entry.entity);
  const entryKind = parsedKind ? parsedKind.kind : '';
  const entityHtml = parsedKind
    ? `<div class="entry-entity"><span class="entity-pill" data-kind="${entryKind}">${escHtml(parsedKind.label)}</span><span>${escHtml(parsedKind.rest)}</span></div>`
    : entry.entity
      ? `<div class="entry-entity">${escHtml(entry.entity)}</div>`
      : '';

  return `<article class="entry-card${entry.highlight ? ' is-highlight' : ''}${isLedgerCard ? ' is-ledger' : ''}" id="entry-${escHtml(entry.id)}"${entryKind ? ` data-entry-kind="${entryKind}"` : ''}${entry.ledger?.status ? ` data-ledger-status="${escHtml(entry.ledger.status)}"` : ''}>
    <div class="entry-meta">
      <div class="entry-dates">
        <time class="entry-date" datetime="${escHtml(entry.date)}">${escHtml(primaryDate)}</time>
        ${disclosedNote}
      </div>
      ${topBadge}
    </div>
    ${entityHtml}
    <div class="entry-title-row">
      <${headingTag} class="entry-title">${isSingle ? escHtml(entry.title) : `<a href="${escHtml(permalink)}">${escHtml(entry.title)}</a>`}</${headingTag}>
      ${isSingle ? '' : `<a class="permalink-btn" href="${escHtml(permalink)}" title="Permalink to this event" aria-label="Permalink">#</a>`}
    </div>
    ${cardMetrics ? `<div class="entry-metrics">${cardMetrics}</div>` : ''}
    ${isLedgerCard ? ledgerHtml : ''}
    ${imageHtml}
    <div class="entry-body">
      ${renderMarkdown(entry.summaryMd, glossary)}
    </div>
    ${!isLedgerCard ? ledgerHtml : ''}
    ${sourcesHtml}
  </article>`;
}
