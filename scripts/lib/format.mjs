/**
 * Shared formatting, metric aggregation (count/sum/max/latest + percent),
 * safe Markdown rendering (via marked), and auto-glossary linking.
 */

import { Marked } from 'marked';
import { VALID_METRIC_AGGREGATIONS, VALID_METRIC_FORMATS } from '../../schema/timeline.schema.mjs';

export { VALID_METRIC_AGGREGATIONS, VALID_METRIC_FORMATS };

export function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escXml(str) {
  return escHtml(str);
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function formatDate(dateStr, precision, locale = 'en-US') {
  if (!dateStr) return '';
  if (precision === 'year' || dateStr.length === 4) return dateStr;
  const parts = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(parts[0], (parts[1] || 1) - 1, parts[2] || 1));
  if (precision === 'month' || parts.length === 2) {
    return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
  }
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
}

export function formatShortDate(dateStr, locale = 'en-US') {
  const parts = String(dateStr || '').split('-').map(Number);
  if (!parts[0]) return '';
  if (parts.length === 1) return dateStr;
  const d = new Date(Date.UTC(parts[0], (parts[1] || 1) - 1, parts[2] || 1));
  return new Intl.DateTimeFormat(locale, {
    day: parts[2] ? '2-digit' : undefined,
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

export function formatMetric(value, format, unit, locale = 'en-US') {
  if (value === null || value === undefined) return '—';
  if (format === 'currency_eur') {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(value);
  }
  if (format === 'currency_usd') {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
  }
  if (format === 'percent') {
    const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);
    const pct = locale.startsWith('fr') ? `${num} %` : `${num}%`;
    return unit ? `${pct} ${unit}` : pct;
  }
  if (format === 'compact') {
    const num = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
    return unit ? `${num} ${unit}` : num;
  }
  const num = new Intl.NumberFormat(locale).format(value);
  return unit ? `${num} ${unit}` : num;
}

export function formatLedgerAmount(value, unit = '€B', { signed = false, locale = 'en-US' } = {}) {
  if (value === null || value === undefined) return '—';
  const sign = signed ? (value > 0 ? '+' : value < 0 ? '−' : '') : value < 0 ? '−' : '';
  const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(Math.abs(value));
  if (unit === '€B') return `${sign}€${num}B`;
  if (unit === '€M') return `${sign}€${num}M`;
  if (unit === '$B') return `${sign}$${num}B`;
  if (unit === '$M') return `${sign}$${num}M`;
  if (unit === 'B F') return `${sign}${num}B F`;
  if (unit === 'M F') return `${sign}${num}M F`;
  return unit ? `${sign}${num} ${unit}` : `${sign}${num}`;
}

export function aggregateMetric(entries, metricDef) {
  const { key, aggregation } = metricDef;
  if (aggregation === 'count') return entries.length;
  if (aggregation === 'sum') {
    return entries.reduce((acc, e) => acc + (typeof e.metrics?.[key] === 'number' ? e.metrics[key] : 0), 0);
  }
  if (aggregation === 'max') {
    return entries.reduce((acc, e) => Math.max(acc, typeof e.metrics?.[key] === 'number' ? e.metrics[key] : 0), 0);
  }
  if (aggregation === 'latest') {
    let bestEntry = null;
    for (const e of entries) {
      if (typeof e.metrics?.[key] !== 'number') continue;
      if (!bestEntry || e.date.localeCompare(bestEntry.date) > 0 || (e.date === bestEntry.date && e.id.localeCompare(bestEntry.id) > 0)) {
        bestEntry = e;
      }
    }
    return bestEntry ? bestEntry.metrics[key] : null;
  }
  return 0;
}

export function stripMarkdownPlain(md, maxLen = 0) {
  const plain = String(md || '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[`*_>#~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!maxLen || plain.length <= maxLen) return plain;
  return `${plain.slice(0, maxLen - 1).trimEnd()}…`;
}

/** Safe Marked instance: escapes raw HTML (blocks XSS) and hardens external links. */
const safeMarked = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    html({ text }) {
      return escHtml(text);
    },
    link({ href, title, tokens }) {
      const label = this.parser.parseInline(tokens);
      const url = String(href || '').trim();
      if (!/^(?:https?:|mailto:)/i.test(url)) return label;
      const titleAttr = title ? ` title="${escHtml(title)}"` : '';
      return `<a href="${escHtml(url)}"${titleAttr} target="_blank" rel="noopener noreferrer">${label}</a>`;
    },
  },
});

/**
 * Link the FIRST match of each glossary term (or alias) per entry,
 * never touching inside HTML tags, <a>, <code>, or <button> elements.
 */
export function applyGlossary(html, glossary) {
  if (!glossary || glossary.length === 0) return html;

  const matchers = [];
  for (const item of glossary) {
    for (const phrase of [item.term, ...(item.aliases || [])].filter(Boolean)) {
      matchers.push({ phrase, item });
    }
  }
  matchers.sort((a, b) => b.phrase.length - a.phrase.length);

  const usedTerms = new Set();
  const tokens = html.split(/(<[^>]+>)/g);
  let skipDepth = 0;

  return tokens
    .map((tok) => {
      if (tok.startsWith('<')) {
        if (/^<(a|code|button)\b/i.test(tok)) skipDepth++;
        else if (/^<\/(a|code|button)>/i.test(tok)) skipDepth = Math.max(0, skipDepth - 1);
        return tok;
      }
      if (skipDepth > 0 || !tok.trim()) return tok;

      let out = tok;
      const replacements = [];
      for (const { phrase, item } of matchers) {
        if (usedTerms.has(item.term)) continue;
        const re = new RegExp(`(^|[\\s('’"«(])(${escapeRegExp(phrase)})(?=$|[\\s.,;:!?)'’"»])`, 'i');
        if (re.test(out)) {
          usedTerms.add(item.term);
          const defPlain = item.definitionMd.replace(/\*\*/g, '');
          const token = `\u0000GLOSS${replacements.length}\u0000`;
          out = out.replace(re, (_, prefix, matched) => {
            replacements.push(
              `<button type="button" class="glossary-term" data-term="${escHtml(item.term)}" data-definition="${escHtml(defPlain)}" data-url="${escHtml(item.url || '')}">${matched}</button>`
            );
            return `${prefix}${token}`;
          });
        }
      }
      if (replacements.length === 0) return out;
      return out.replace(/\u0000GLOSS(\d+)\u0000/g, (_, idx) => replacements[Number(idx)]);
    })
    .join('');
}

export function renderMarkdown(md, glossary = []) {
  if (!md) return '';
  const html = String(safeMarked.parse(String(md).trim())).trim();
  return applyGlossary(html, glossary);
}
