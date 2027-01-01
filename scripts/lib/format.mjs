/**
 * Shared formatting, metric aggregation (count/sum/max/latest + percent),
 * safe Markdown rendering, and auto-glossary linking.
 */

export const VALID_METRIC_FORMATS = ['count', 'number', 'compact', 'currency_eur', 'currency_usd', 'percent'];
export const VALID_METRIC_AGGREGATIONS = ['count', 'sum', 'max', 'latest'];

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

/**
 * Aggregate a metric across a list of entries.
 * - count: number of entries
 * - sum: sum of non-null numeric values
 * - max: maximum non-null numeric value (or 0 if none)
 * - latest: value from the chronologically latest entry having a numeric value (or null if none)
 */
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

function renderInlineMarkdown(raw) {
  let s = escHtml(raw);
  const codeSlots = [];
  s = s.replace(/`([^`]+)`/g, (_, code) => {
    const idx = codeSlots.length;
    codeSlots.push(`<code>${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSlots[Number(idx)]);
  return s;
}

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
      for (const { phrase, item } of matchers) {
        if (usedTerms.has(item.term)) continue;
        const re = new RegExp(`(^|[\\s('’"«(])(${escapeRegExp(phrase)})(?=$|[\\s.,;:!?)'’"»])`, 'i');
        if (re.test(out)) {
          usedTerms.add(item.term);
          const defPlain = item.definitionMd.replace(/\*\*/g, '');
          out = out.replace(
            re,
            (_, prefix, matched) =>
              `${prefix}<button type="button" class="glossary-term" data-term="${escHtml(item.term)}" data-definition="${escHtml(defPlain)}" data-url="${escHtml(item.url || '')}">${matched}</button>`
          );
        }
      }
      return out;
    })
    .join('');
}

export function renderMarkdown(md, glossary = []) {
  if (!md) return '';
  const blocks = String(md)
    .trim()
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      if (lines.length === 1 && lines[0].startsWith('### ')) {
        return `<h3>${renderInlineMarkdown(lines[0].slice(4))}</h3>`;
      }
      if (lines.length > 0 && lines.every((l) => /^[-*]\s+/.test(l))) {
        const items = lines.map((l) => `<li>${renderInlineMarkdown(l.replace(/^[-*]\s+/, ''))}</li>`).join('');
        return `<ul>${items}</ul>`;
      }
      return `<p>${renderInlineMarkdown(lines.join(' '))}</p>`;
    })
    .join('\n');
  return applyGlossary(blocks, glossary);
}
