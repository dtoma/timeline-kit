/**
 * Pure RFC 4180 CSV & typed spreadsheet cell parsers (zero dependencies).
 */

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const DATE_RE = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

/** Parse RFC 4180 CSV supporting quoted multiline fields, escaped quotes, CRLF/LF, and BOM. */
export function parseCsv(input) {
  const text = String(input ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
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
