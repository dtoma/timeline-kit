#!/usr/bin/env node
/**
 * Google Sheets / Local CSV -> Canonical Timeline JSON compiler & validator.
 * Zero external dependencies (Node >= 20).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { parseBool, parseCsv, parseDate, parseNumber, rowsToObjects, SLUG_RE, splitList } from './lib/csv.mjs';
import {
  aggregateMetric,
  stripMarkdownPlain,
  VALID_METRIC_AGGREGATIONS,
  VALID_METRIC_FORMATS,
} from './lib/format.mjs';

export { parseCsv };

const REQUIRED_TABS = ['config', 'fields', 'entries', 'sources', 'glossary'];
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

async function loadTabCsv(tabName, opts) {
  if (opts.localDir) {
    return fs.readFile(path.join(opts.localDir, `${tabName}.csv`), 'utf8');
  }
  const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(opts.sheetId)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tabName)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch Google Sheet tab "${tabName}" (HTTP ${res.status}).`);
  }
  return res.text();
}

export function compileTimeline(rawTabs, opts = {}) {
  const errors = [];
  const warnings = [];

  // 1. Config
  const cfgMap = Object.fromEntries(
    rowsToObjects(parseCsv(rawTabs.config))
      .filter((r) => r.key)
      .map((r) => [r.key, r.value ?? ''])
  );

  if (!cfgMap.title) errors.push('config: missing required key "title"');
  const rawAccent = cfgMap.accent_color || '#8B1E1E';
  if (!HEX_COLOR_RE.test(rawAccent)) {
    warnings.push(`config: accent_color "${rawAccent}" is not a valid #RRGGBB hex; using #8B1E1E`);
  }

  const config = {
    title: cfgMap.title || 'Untitled Timeline',
    subtitle: cfgMap.subtitle || undefined,
    locale: cfgMap.locale || 'fr-FR',
    theme: ['investigative-newspaper', 'editorial-zine', 'minimal'].includes(cfgMap.theme)
      ? cfgMap.theme
      : 'investigative-newspaper',
    accentColor: HEX_COLOR_RE.test(rawAccent) ? rawAccent : '#8B1E1E',
    defaultSort: cfgMap.default_sort === 'asc' ? 'asc' : 'desc',
    siteUrl: cfgMap.site_url || undefined,
    authorName: cfgMap.author_name || undefined,
    authorUrl: cfgMap.author_url || undefined,
    aboutMd: cfgMap.about_md || undefined,
    methodologyMd: cfgMap.methodology_md || undefined,
    widgetDefaultLimit: Math.max(1, Math.min(50, Number(cfgMap.widget_default_limit) || 5)),
    embedAllowedOrigins: cfgMap.embed_allowed_origins || '*',
  };

  // 2. Fields (facets & metrics)
  const facets = [];
  const metrics = [];
  for (const r of rowsToObjects(parseCsv(rawTabs.fields))) {
    if (!r.kind && !r.key) continue;
    if (!/^[a-z][a-z0-9_]*$/.test(r.key || '')) {
      errors.push(`fields row ${r.__row}: invalid key "${r.key}" (use snake_case)`);
      continue;
    }
    if (r.kind === 'facet') {
      facets.push({
        key: r.key,
        label: r.label || r.key,
        multi: parseBool(r.multi, false),
        allowedValues: splitList(r.allowed_values),
        disclaimer: r.disclaimer || undefined,
        showInCard: parseBool(r.show_in_card, true),
      });
    } else if (r.kind === 'metric') {
      metrics.push({
        key: r.key,
        label: r.label || r.key,
        unit: r.unit || undefined,
        format: VALID_METRIC_FORMATS.includes(r.format) ? r.format : 'number',
        aggregation: VALID_METRIC_AGGREGATIONS.includes(r.aggregation) ? r.aggregation : 'sum',
        disclaimer: r.disclaimer || undefined,
        showInScoreboard: parseBool(r.show_in_scoreboard, true),
        showInCard: parseBool(r.show_in_card, true),
      });
    } else {
      errors.push(`fields row ${r.__row}: unknown kind "${r.kind}" (expected "facet" or "metric")`);
    }
  }

  // 3. Sources grouped by entry_id
  const sourcesByEntry = new Map();
  for (const r of rowsToObjects(parseCsv(rawTabs.sources))) {
    if (!r.entry_id && !r.url) continue;
    if (!r.entry_id) {
      errors.push(`sources row ${r.__row}: missing entry_id`);
      continue;
    }
    if (!r.url || !/^https?:\/\//i.test(r.url)) {
      errors.push(`sources row ${r.__row}: invalid url "${r.url}"`);
      continue;
    }
    const kind = ['official', 'press', 'technical', 'legal'].includes(r.kind) ? r.kind : null;
    if (r.kind && !kind) warnings.push(`sources row ${r.__row}: unknown kind "${r.kind}"`);

    const list = sourcesByEntry.get(r.entry_id) ?? [];
    list.push({
      title: r.title || r.publisher || r.url,
      publisher: r.publisher || null,
      publishedDate: r.published_date || null,
      url: r.url,
      archiveUrl: r.archive_url || null,
      kind,
    });
    sourcesByEntry.set(r.entry_id, list);
  }

  // 4. Entries
  const seenIds = new Set();
  const entries = [];
  for (const r of rowsToObjects(parseCsv(rawTabs.entries))) {
    if (!r.id && !r.title) continue;
    const id = r.id;
    if (!id || !SLUG_RE.test(id)) {
      errors.push(`entries row ${r.__row}: invalid slug id "${id}" (use lowercase letters, digits, hyphens)`);
      continue;
    }
    if (seenIds.has(id)) {
      errors.push(`entries row ${r.__row}: duplicate id "${id}"`);
      continue;
    }
    seenIds.add(id);

    const status = ['published', 'draft', 'archived'].includes(r.status) ? r.status : 'draft';
    if (!r.status) warnings.push(`entries row ${r.__row} (${id}): blank status, defaulting to "draft"`);
    if (!opts.includeDrafts && status !== 'published') continue;

    const parsedDate = parseDate(r.date);
    if (!parsedDate || !parsedDate.valid) {
      errors.push(`entries row ${r.__row} (${id}): invalid date "${r.date}" (expected YYYY-MM-DD, YYYY-MM, or YYYY)`);
      continue;
    }

    let disclosedDate = null;
    if (r.disclosed_date) {
      const pd = parseDate(r.disclosed_date);
      if (!pd || !pd.valid) {
        errors.push(`entries row ${r.__row} (${id}): invalid disclosed_date "${r.disclosed_date}"`);
        continue;
      }
      disclosedDate = pd.value;
    }

    if (!r.title) {
      errors.push(`entries row ${r.__row} (${id}): missing title`);
      continue;
    }
    if (!r.summary_md) {
      errors.push(`entries row ${r.__row} (${id}): missing summary_md`);
      continue;
    }

    const entryFacets = {};
    for (const f of facets) {
      const raw = r[f.key] ?? '';
      const vals = f.multi ? splitList(raw) : raw ? [raw] : [];
      if (f.allowedValues.length > 0) {
        for (const v of vals) {
          if (!f.allowedValues.includes(v)) {
            warnings.push(`entries row ${r.__row} (${id}): facet "${f.key}" has unlisted value "${v}"`);
          }
        }
      }
      entryFacets[f.key] = vals;
    }

    const entryMetrics = {};
    for (const m of metrics) {
      if (m.aggregation === 'count' && !(m.key in r)) continue;
      const num = parseNumber(r[m.key]);
      if (Number.isNaN(num)) {
        errors.push(`entries row ${r.__row} (${id}): metric "${m.key}" is not a valid number ("${r[m.key]}")`);
      } else {
        entryMetrics[m.key] = num;
      }
    }

    const entrySources = sourcesByEntry.get(id) ?? [];
    if (status === 'published' && entrySources.length === 0) {
      warnings.push(`entries row ${r.__row} (${id}): published entry has no linked citations in "sources"`);
    }

    entries.push({
      id,
      status,
      date: parsedDate.value,
      datePrecision: parsedDate.precision,
      disclosedDate,
      title: r.title,
      entity: r.entity || null,
      summaryMd: r.summary_md,
      threadId: r.thread_id || null,
      threadLabel: r.thread_label || null,
      highlight: parseBool(r.highlight, false),
      image: r.image_url ? { url: r.image_url, alt: r.image_alt || undefined, credit: r.image_credit || undefined } : null,
      facets: entryFacets,
      metrics: entryMetrics,
      sources: entrySources,
    });
  }

  for (const entryId of sourcesByEntry.keys()) {
    if (!seenIds.has(entryId)) {
      warnings.push(`sources: entry_id "${entryId}" does not match any row in "entries"`);
    }
  }

  entries.sort((a, b) => {
    const cmp = a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
    return config.defaultSort === 'desc' ? -cmp : cmp;
  });

  // 5. Threads (chronological within each thread)
  const threadMap = new Map();
  for (const e of entries) {
    if (!e.threadId) continue;
    const t = threadMap.get(e.threadId) ?? { id: e.threadId, label: e.threadLabel || e.threadId, items: [] };
    if (e.threadLabel && t.label === t.id) t.label = e.threadLabel;
    t.items.push(e);
    threadMap.set(e.threadId, t);
  }
  const threads = [...threadMap.values()].map((t) => {
    t.items.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    return { id: t.id, label: t.label, entryIds: t.items.map((x) => x.id) };
  });

  // 6. Glossary
  const glossary = rowsToObjects(parseCsv(rawTabs.glossary))
    .filter((r) => r.term && r.definition_md)
    .map((r) => ({
      term: r.term,
      aliases: splitList(r.aliases),
      definitionMd: r.definition_md,
      url: r.url || null,
    }));

  // 7. Stats & scoreboard totals
  const metricTotals = Object.fromEntries(metrics.map((m) => [m.key, aggregateMetric(entries, m)]));

  const facetCounts = {};
  for (const f of facets) {
    const counts = {};
    for (const e of entries) {
      for (const v of e.facets[f.key] ?? []) counts[v] = (counts[v] ?? 0) + 1;
    }
    facetCounts[f.key] = counts;
  }

  const entityCounts = {};
  for (const e of entries) {
    if (e.entity) entityCounts[e.entity] = (entityCounts[e.entity] ?? 0) + 1;
  }

  const sortedDates = entries.map((e) => e.date).sort();
  const timeline = {
    schemaVersion: '1.0',
    generatedAt: new Date().toISOString(),
    source: { adapter: opts.localDir ? 'local-csv' : 'google-sheets', ref: opts.localDir || opts.sheetId },
    config,
    fields: { facets, metrics },
    entries,
    threads,
    glossary,
    stats: {
      totalEntries: entries.length,
      dateRange: { earliest: sortedDates[0] ?? null, latest: sortedDates[sortedDates.length - 1] ?? null },
      metrics: metricTotals,
      facetCounts,
      entityCounts,
    },
  };

  // Compact widget payload for Ghost embed
  const scoreboard = metrics
    .filter((m) => m.showInScoreboard)
    .map((m) => ({
      key: m.key,
      label: m.label,
      unit: m.unit,
      format: m.format,
      value: metricTotals[m.key],
      disclaimer: m.disclaimer,
    }));

  const newestFirst = [...entries].sort((a, b) => -(a.date.localeCompare(b.date) || a.id.localeCompare(b.id)));
  const cardMetrics = metrics.filter((m) => m.showInCard);
  const widget = {
    schemaVersion: '1.0',
    generatedAt: timeline.generatedAt,
    title: config.title,
    subtitle: config.subtitle,
    siteUrl: config.siteUrl,
    locale: config.locale,
    theme: config.theme,
    accentColor: config.accentColor,
    scoreboard,
    latestEntries: newestFirst.slice(0, config.widgetDefaultLimit).map((e) => {
      const pm = cardMetrics.find((m) => typeof e.metrics[m.key] === 'number' && (e.metrics[m.key] > 0 || m.format === 'percent'));
      return {
        id: e.id,
        date: e.date,
        datePrecision: e.datePrecision,
        title: e.title,
        entity: e.entity,
        excerpt: stripMarkdownPlain(e.summaryMd, 180),
        highlight: e.highlight,
        sourceCount: e.sources.length,
        primaryMetric: pm ? { label: pm.label, value: e.metrics[pm.key], format: pm.format, unit: pm.unit } : undefined,
      };
    }),
  };

  return { timeline, widget, errors, warnings };
}

function parseCliArgs(argv) {
  const args = { includeDrafts: false };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--local-dir') args.localDir = argv[++i];
    else if (k === '--sheet-id') args.sheetId = argv[++i];
    else if (k === '--out') args.out = argv[++i];
    else if (k === '--widget-out') args.widgetOut = argv[++i];
    else if (k === '--include-drafts') args.includeDrafts = true;
    else throw new Error(`Unknown argument: ${k}`);
  }
  args.sheetId = args.sheetId || process.env.TIMELINE_SHEET_ID;
  if (!args.localDir && !args.sheetId) {
    throw new Error('Provide either --local-dir <dir> or --sheet-id <ID> (or TIMELINE_SHEET_ID env var).');
  }
  args.out = args.out || 'dist/timeline.json';
  return args;
}

async function main() {
  const opts = parseCliArgs(process.argv);
  const rawTabs = {};
  for (const tab of REQUIRED_TABS) {
    rawTabs[tab] = await loadTabCsv(tab, opts);
  }

  const { timeline, widget, errors, warnings } = compileTimeline(rawTabs, opts);
  for (const w of warnings) console.warn(`[WARN]  ${w}`);
  for (const e of errors) console.error(`[ERROR] ${e}`);

  if (errors.length > 0) {
    console.error(`\nBuild aborted with ${errors.length} error(s).`);
    process.exit(1);
  }

  await fs.mkdir(path.dirname(opts.out), { recursive: true });
  await fs.writeFile(opts.out, JSON.stringify(timeline, null, 2) + '\n', 'utf8');
  console.log(
    `Wrote ${opts.out} (${timeline.entries.length} published entries, ${timeline.threads.length} thread(s), ${timeline.glossary.length} glossary terms)`
  );

  if (opts.widgetOut) {
    await fs.mkdir(path.dirname(opts.widgetOut), { recursive: true });
    await fs.writeFile(opts.widgetOut, JSON.stringify(widget, null, 2) + '\n', 'utf8');
    console.log(`Wrote ${opts.widgetOut} (${widget.latestEntries.length} latest entries for embed widget)`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
