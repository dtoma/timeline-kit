/**
 * Strict RFC 4180 CSV (via csv-parse) & typed spreadsheet cell parsers.
 */

import { parse } from 'csv-parse/sync';
import { DATE_RE, SLUG_RE } from '../../schema/timeline.schema.mjs';

export { DATE_RE, SLUG_RE };

/** Parse RFC 4180 CSV strictly (BOM-safe, multiline fields, escaped quotes, column-count check). */
export function parseCsv(input) {
  const text = String(input ?? '');
  if (!text.trim()) return [];
  const rows = parse(text, {
    bom: true,
    skip_empty_lines: true,
    relax_quotes: false,
    relax_column_count: false,
  });
  return rows.filter((r) => r.some((cell) => String(cell).trim() !== ''));
}

export function rowsToObjects(rows) {
  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r, idx) => {
    const obj = { __row: idx + 2 };
    headers.forEach((h, i) => {
      if (h) obj[h] = (r[i] ?? '').trim();
    });
    return obj;
  });
}

export function parseBool(val, fallback = false) {
  if (val === undefined || val === '') return fallback;
  const v = String(val).trim().toLowerCase();
  if (['true', '1', 'yes', 'oui', 'vrai'].includes(v)) return true;
  if (['false', '0', 'no', 'non', 'faux'].includes(v)) return false;
  return fallback;
}

export function parseNumber(val) {
  if (val === undefined || val === null) return null;
  const cleaned = String(val)
    .replace(/[\s\u00A0_]/g, '')
    .replace(/\u2212/g, '-')
    .replace(',', '.');
  if (cleaned === '') return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

export function parseDate(raw) {
  if (!raw) return null;
  const m = DATE_RE.exec(raw.trim());
  if (!m) return { valid: false, value: raw };
  const [, , month, day] = m;
  if (month && (Number(month) < 1 || Number(month) > 12)) return { valid: false, value: raw };
  if (day && (Number(day) < 1 || Number(day) > 31)) return { valid: false, value: raw };
  const precision = day ? 'day' : month ? 'month' : 'year';
  return { valid: true, value: raw.trim(), precision };
}

export function splitList(raw) {
  if (!raw) return [];
  return String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
