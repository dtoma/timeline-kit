#!/usr/bin/env node
/**
 * Scaffold a new minimalist TimelineKit folder under timelines/<slug>/.
 *
 * Usage:
 *   npm run new-timeline -- <slug> [--title "My Timeline"] [--sort desc|asc] [--accent "#1E3A5F"] [--ledgers]
 */

import fs from 'node:fs/promises';
import path from 'node:path';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(rows) {
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

function titleFromSlug(slug) {
  return slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export async function createTimelineScaffold({
  slug,
  title = '',
  subtitle = 'A source-backed chronology of key events and official findings.',
  sort = 'desc',
  accent = '#8B1E1E',
  ledgers = false,
  baseDir = 'timelines',
} = {}) {
  if (!slug || !SLUG_RE.test(slug)) {
    throw new Error(`Invalid slug "${slug || ''}". Use lowercase letters, digits, and hyphens (e.g. "energy-grid").`);
  }
  if (sort !== 'asc' && sort !== 'desc') {
    throw new Error(`Invalid --sort "${sort}". Use "asc" or "desc".`);
  }
  if (!HEX_RE.test(accent)) {
    throw new Error(`Invalid --accent "${accent}". Use #RRGGBB (e.g. "#1E3A5F").`);
  }

  let site = {};
  try {
    site = JSON.parse(await fs.readFile(path.join(baseDir, 'site.json'), 'utf8'));
  } catch {
    // Optional site.json
  }

  const targetDir = path.join(baseDir, slug);
  try {
    await fs.access(targetDir);
    throw new Error(`Directory already exists: ${targetDir}`);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  const resolvedTitle = title.trim() || titleFromSlug(slug);
  const siteBase = (site.siteUrl || '').replace(/\/+$/, '');
  const siteUrl = siteBase ? `${siteBase}/${slug}` : '';
  const today = new Date().toISOString().slice(0, 10);
  const starterId = `${today.slice(0, 7)}-first-milestone`;

  const configRows = [
    ['key', 'value', 'notes'],
    ['title', resolvedTitle, 'Main broadsheet title & RSS title'],
    ['subtitle', subtitle, 'Short deck displayed beneath the masthead'],
    ['locale', site.locale || 'en-US', 'BCP-47 locale for date & number formatting'],
    ['accent_color', accent, 'Single editorial accent color (#RRGGBB)'],
    ['default_sort', sort, 'Default order: desc (newest first) or asc (chronological)'],
    ['site_url', siteUrl, 'Public URL of this timeline subfolder (auto-derived if blank)'],
    ['author_name', site.authorName || '', 'Author or publication name'],
    ['author_url', site.authorUrl || '', 'Link to main blog or profile'],
    [
      'thesis_md',
      `**Core takeaway in one plain sentence.** Summarize the main trend shown in this timeline.\n\n## What this timeline tracks\n\n- **Included:** Verified public events, primary official releases, and audited figures.\n- **Not included:** Unverified claims or unrelated incidents.`,
      'Editorial thesis and scope shown above the timeline spine (use ## for subheadings)',
    ],
    [
      'about_md',
      `Background context for this timeline.\n\n### Key reports & further reading\n\n- **Primary Source**, [*Report Title*](https://example.org/) (${today.slice(0, 4)}) — one-line takeaway.`,
      'Markdown shown inside the collapsed studies drawer (use ### for subheadings)',
    ],
    [
      'methodology_md',
      'Every entry cites primary official documents, legal rulings, or established reporting.',
      'Methodology note shown inside the collapsed studies drawer',
    ],
    ['widget_default_limit', '5', 'Default number of entries shown in the Ghost embeddable widget'],
  ];

  const metricsRows = [
    ['key', 'label', 'unit', 'format', 'aggregation', 'disclaimer', 'show_in_scoreboard', 'show_in_card'],
    ['entries_count', 'Documented events', '', 'count', 'count', 'Total published events documented in this timeline.', 'false', 'false'],
  ];

  const entryHeaders = [
    'id',
    'status',
    'date',
    'disclosed_date',
    'title',
    'entity',
    'summary_md',
    'highlight',
    'image_url',
    'image_alt',
    'image_credit',
  ];
  if (ledgers) {
    entryHeaders.push(
      'card_kind',
      'ledger_period',
      'ledger_scope',
      'ledger_unit',
      'ledger_in',
      'ledger_out',
      'ledger_balance',
      'ledger_note'
    );
  }

  const starterRow = [
    starterId,
    'published',
    today,
    '',
    'Replace with your first verified milestone',
    'Primary Institution',
    'Describe what happened in two or three short, plain sentences.\n\nAdd concrete numbers or outcomes and link a primary source in `sources.csv`.',
    'true',
    '',
    '',
    '',
  ];
  const draftRow = [
    `${today.slice(0, 7)}-draft-note`,
    'draft',
    today,
    '',
    '[DRAFT] Private working note (never published)',
    'Institution',
    'Rows with status `draft` are excluded from the built site.',
    'false',
    '',
    '',
    '',
  ];
  if (ledgers) {
    starterRow.push('event', today.slice(0, 4), 'Core budget', '€B', '100', '98', '2', 'Example annual ledger');
    draftRow.push('event', '', '', '', '', '', '', '');
  }

  const entriesRows = [entryHeaders, starterRow, draftRow];

  const sourcesRows = [
    ['entry_id', 'title', 'publisher', 'published_date', 'url', 'archive_url', 'kind'],
    [starterId, 'Replace with primary source title', 'Official Publisher', today, 'https://example.org/primary-source', '', 'official'],
  ];

  const glossaryRows = [
    ['term', 'aliases', 'definition_md', 'url'],
    ['Primary Institution', '', 'Short plain-English definition shown in a click-to-read popover on first mention.', 'https://example.org/'],
  ];

  await fs.mkdir(targetDir, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(targetDir, 'config.csv'), toCsv(configRows), 'utf8'),
    fs.writeFile(path.join(targetDir, 'metrics.csv'), toCsv(metricsRows), 'utf8'),
    fs.writeFile(path.join(targetDir, 'entries.csv'), toCsv(entriesRows), 'utf8'),
    fs.writeFile(path.join(targetDir, 'sources.csv'), toCsv(sourcesRows), 'utf8'),
    fs.writeFile(path.join(targetDir, 'glossary.csv'), toCsv(glossaryRows), 'utf8'),
  ]);

  return { targetDir, slug, title: resolvedTitle, siteUrl };
}

function parseCliArgs(argv) {
  const opts = { slug: '', title: '', sort: 'desc', accent: '#8B1E1E', ledgers: false, baseDir: 'timelines' };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--title') opts.title = argv[++i] || '';
    else if (a === '--sort') opts.sort = argv[++i] || 'desc';
    else if (a === '--accent') opts.accent = argv[++i] || '#8B1E1E';
    else if (a === '--base-dir') opts.baseDir = argv[++i] || 'timelines';
    else if (a === '--ledgers') opts.ledgers = true;
    else if (a === '--help' || a === '-h') {
      console.log('Usage: npm run new-timeline -- <slug> [--title "My Timeline"] [--sort desc|asc] [--accent "#1E3A5F"] [--ledgers]');
      process.exit(0);
    } else if (!a.startsWith('-') && !opts.slug) {
      opts.slug = a;
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return opts;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  createTimelineScaffold(parseCliArgs(process.argv))
    .then(({ targetDir, slug, siteUrl }) => {
      console.log(`Created ${targetDir}/ (config.csv, metrics.csv, entries.csv, sources.csv, glossary.csv).`);
      console.log(`Next steps:`);
      console.log(`  1. Edit the CSVs in ${targetDir}/`);
      console.log(`  2. Run: npm test && npm run build && npm run verify`);
      console.log(`  3. Commit & push to main → deploys to ${siteUrl || `/${slug}/`}`);
    })
    .catch((err) => {
      console.error(`Error: ${err.message}`);
      process.exit(1);
    });
}
