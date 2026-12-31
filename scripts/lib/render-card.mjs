/**
 * Shared HTML partials for TimelineKit pages (entry card, fonts, popover).
 */

import { escHtml, formatDate, formatMetric, renderMarkdown } from './format.mjs';

export const SOURCE_KIND_LABELS = {
  official: 'Officiel',
  press: 'Presse',
  technical: 'Technique',
  legal: 'Juridique',
};

export function fontsHeadTags() {
  return [
    '<link rel="preconnect" href="https://fonts.googleapis.com" />',
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />',
    '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Inter:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,600;0,6..72,700;1,6..72,400&display=swap" />',
  ].join('\n  ');
}

export function accentStyleTag(accentColor) {
  const color = escHtml(accentColor || '#8B1E1E');
  return `<style>:root { --accent-base: ${color}; --accent: ${color}; }</style>`;
}

export function renderPopoverHtml() {
  return `<div id="info-popover" class="popover" role="dialog" aria-modal="false" hidden>
    <div class="popover-head">
      <h3 id="popover-title" class="popover-title"></h3>
      <button type="button" id="popover-close" class="popover-close" aria-label="Fermer">×</button>
    </div>
    <p id="popover-body" class="popover-body"></p>
    <a id="popover-link" class="popover-link" href="#" target="_blank" rel="noopener noreferrer" hidden>En savoir plus →</a>
  </div>`;
}

export function renderEntryCard(entry, timeline, { basePath = '', isSingle = false } = {}) {
  const { config, fields, threads, glossary } = timeline;
  const locale = config.locale || 'fr-FR';
  const primaryDate = formatDate(entry.date, entry.datePrecision, locale);
  const disclosedNote =
    entry.disclosedDate && entry.disclosedDate !== entry.date
      ? `<span class="entry-disclosed">Révélé le ${escHtml(formatDate(entry.disclosedDate, 'day', locale))}</span>`
      : '';

  const cardMetrics = fields.metrics
    .filter((m) => m.showInCard && typeof entry.metrics[m.key] === 'number' && (entry.metrics[m.key] > 0 || m.format === 'percent'))
    .map(
      (m) =>
        `<div class="metric-callout"><strong>${escHtml(formatMetric(entry.metrics[m.key], m.format, m.unit, locale))}</strong><span>${escHtml(m.label)}</span></div>`
    )
    .join('');

  const cardFacets = fields.facets
    .filter((f) => f.showInCard)
    .flatMap((f) =>
      (entry.facets[f.key] || []).map(
        (val) =>
          `<button type="button" class="facet-tag" data-filter-facet="${escHtml(f.key)}" data-filter-value="${escHtml(val)}">${escHtml(val)}</button>`
      )
    )
    .join('');

  const threadObj = entry.threadId ? threads.find((t) => t.id === entry.threadId) : null;
  const threadHtml =
    threadObj && threadObj.entryIds.length > 1 && !isSingle
      ? `<div class="entry-thread-row"><button type="button" class="thread-pill" data-filter-thread="${escHtml(threadObj.id)}">Dossier : ${escHtml(threadObj.label)} (${threadObj.entryIds.length} événements) →</button></div>`
      : '';

  const imageHtml = entry.image
    ? `<figure class="entry-image"><img src="${escHtml(entry.image.url)}" alt="${escHtml(entry.image.alt || entry.title)}" loading="lazy" />${entry.image.credit ? `<figcaption>${escHtml(entry.image.credit)}</figcaption>` : ''}</figure>`
    : '';

  const sourcesHtml =
    entry.sources.length > 0
      ? `<div class="entry-sources">
          <h3 class="entry-sources-heading">Sources &amp; citations (${entry.sources.length})</h3>
          <ol class="sources-list">
            ${entry.sources
              .map((s) => {
                const badge = s.kind
                  ? `<span class="source-badge" data-kind="${escHtml(s.kind)}">${escHtml(SOURCE_KIND_LABELS[s.kind] || s.kind)}</span>`
                  : '';
                const pub = s.publisher ? `<span class="source-publisher">— ${escHtml(s.publisher)}</span>` : '';
                const archiveHref = s.archiveUrl || `https://web.archive.org/web/*/${encodeURIComponent(s.url)}`;
                const archiveLabel = s.archiveUrl ? '[archive]' : '[wayback]';
                return `<li class="source-item">${badge}<a href="${escHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escHtml(s.title)}</a>${pub}<a class="source-archive" href="${escHtml(archiveHref)}" target="_blank" rel="noopener noreferrer" title="Consulter la version archivée">${archiveLabel}</a></li>`;
              })
              .join('\n            ')}
          </ol>
        </div>`
      : '';

  const permalink = `${basePath}e/${encodeURIComponent(entry.id)}/`;
  const headingTag = isSingle ? 'h1' : 'h2';

  return `<article class="entry-card${entry.highlight ? ' is-highlight' : ''}" id="entry-${escHtml(entry.id)}">
    <div class="entry-meta">
      <div class="entry-dates">
        <time class="entry-date" datetime="${escHtml(entry.date)}">${escHtml(primaryDate)}</time>
        ${disclosedNote}
      </div>
      ${entry.highlight ? '<span class="entry-highlight-tag">Fait marquant</span>' : ''}
    </div>
    ${entry.entity ? (isSingle ? `<div class="entry-entity-btn" style="cursor:default">${escHtml(entry.entity)}</div>` : `<button type="button" class="entry-entity-btn" data-filter-entity="${escHtml(entry.entity)}">${escHtml(entry.entity)}</button>`) : ''}
    <div class="entry-title-row">
      <${headingTag} class="entry-title">${isSingle ? escHtml(entry.title) : `<a href="${escHtml(permalink)}">${escHtml(entry.title)}</a>`}</${headingTag}>
      ${isSingle ? '' : `<a class="permalink-btn" href="${escHtml(permalink)}" title="Permalien de cet événement" aria-label="Permalien">#</a>`}
    </div>
    ${cardMetrics ? `<div class="entry-metrics">${cardMetrics}</div>` : ''}
    ${imageHtml}
    <div class="entry-body">
      ${renderMarkdown(entry.summaryMd, glossary)}
    </div>
    ${threadHtml}
    ${cardFacets && !isSingle ? `<div class="entry-facets">${cardFacets}</div>` : ''}
    ${sourcesHtml}
  </article>`;
}
