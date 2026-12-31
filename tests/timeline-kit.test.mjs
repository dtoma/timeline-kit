import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

import { parseCsv, parseDate, parseNumber } from '../scripts/lib/csv.mjs';
import { aggregateMetric, applyGlossary, formatMetric, renderMarkdown } from '../scripts/lib/format.mjs';
import { buildEntryPermalinkHtml, buildIndexHtml, buildRssXml } from '../scripts/lib/render-pages.mjs';
import { buildWidgetHtml } from '../scripts/lib/render-widget.mjs';
import { compileTimeline } from '../scripts/sheets-adapter.mjs';

async function readTabs(dir) {
  const tabs = {};
  for (const name of ['config', 'fields', 'entries', 'sources', 'glossary']) {
    tabs[name] = await fs.readFile(path.join(dir, `${name}.csv`), 'utf8');
  }
  return tabs;
}

test('csv parser handles multiline quoted fields, escaped quotes, and French decimals', () => {
  const rows = parseCsv('a,b\n"line 1\nline ""2""","1,4 million"\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[1][0], 'line 1\nline "2"');
  assert.equal(rows[1][1], '1,4 million');
  assert.equal(parseNumber('53,5'), 53.5);
  assert.equal(parseNumber('5 000 000'), 5000000);
  assert.equal(parseDate('1945-10-04').precision, 'day');
  assert.equal(parseDate('2024-03').precision, 'month');
  assert.equal(parseDate('1967').precision, 'year');
  assert.equal(parseDate('2024-13-01').valid, false);
});

test('formatMetric & aggregateMetric support percent and chronological latest aggregation', () => {
  assert.equal(formatMetric(53, 'percent', '', 'fr-FR'), '53 %');
  assert.equal(formatMetric(53.5, 'percent', '', 'fr-FR'), '53,5 %');
  assert.equal(formatMetric(null, 'percent', '', 'fr-FR'), '—');

  const sampleEntries = [
    { id: 'c', date: '2026-10-27', metrics: { cotisations_pct: 53 } },
    { id: 'a', date: '1945-10-04', metrics: { cotisations_pct: null } },
    { id: 'b', date: '1990-12-29', metrics: { cotisations_pct: 90 } },
  ];
  // Must pick 53 (2026-10-27) even when entries are unsorted
  assert.equal(aggregateMetric(sampleEntries, { key: 'cotisations_pct', aggregation: 'latest' }), 53);
  // Filtered slice without 2026 picks 90 (1990-12-29)
  assert.equal(aggregateMetric(sampleEntries.slice(1), { key: 'cotisations_pct', aggregation: 'latest' }), 90);
  // Slice with no values returns null
  assert.equal(aggregateMetric([sampleEntries[1]], { key: 'cotisations_pct', aggregation: 'latest' }), null);
});

test('renderMarkdown escapes HTML and applyGlossary links only first occurrence outside code/links', () => {
  const glossary = [{ term: 'CNIL', aliases: [], definitionMd: 'Autorité française.', url: 'https://www.cnil.fr/' }];
  const html = renderMarkdown(
    'Voir `CNIL` et [CNIL](https://www.cnil.fr/) puis la CNIL et encore la CNIL <script>alert(1)</script>.',
    glossary
  );
  assert.equal(html.includes('<script>'), false, 'Raw script tags must be escaped');
  assert.equal((html.match(/class="glossary-term"/g) || []).length, 1, 'Should link only first plain-text match');
});

test('french-public-breaches template compiles cleanly and renders full site + widget', async () => {
  const raw = await readTabs('templates/french-public-breaches/sheets');
  const { timeline, widget, errors, warnings } = compileTimeline(raw, { localDir: 'templates/french-public-breaches/sheets' });

  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  assert.equal(timeline.entries.length, 6);
  assert.equal(timeline.stats.metrics.records_exposed, 54400000);
  assert.equal(timeline.stats.metrics.cnil_fine_eur, 5000000);

  const indexHtml = buildIndexHtml(timeline);
  assert.ok(indexHtml.includes('class="threads-strip"'));
  assert.ok(indexHtml.includes('assets/shared-ui.js'));
  assert.equal(indexHtml.includes('2026-12-brouillon-exemple'), false);

  const widgetHtml = buildWidgetHtml(widget, timeline);
  assert.ok(widgetHtml.includes('assets/widget.css'));
  assert.ok(widgetHtml.includes('assets/widget-app.js'));
});

test('securite-sociale template validates chronological asc sort, evolving latest percent metric, and 2 threads', async () => {
  const raw = await readTabs('templates/securite-sociale/sheets');
  const { timeline, widget, errors, warnings } = compileTimeline(raw, { localDir: 'templates/securite-sociale/sheets' });

  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  assert.equal(timeline.entries.length, 10);
  assert.equal(timeline.entries[0].date, '1944-03-15');
  assert.equal(timeline.entries.at(-1).date, '2026-10-27');
  assert.equal(timeline.stats.metrics.cotisations_pct, 53);
  assert.equal(timeline.threads.length, 2);

  const indexHtml = buildIndexHtml(timeline);
  assert.ok(indexHtml.includes('↑ Chronologique'));
  assert.ok(indexHtml.includes('53 %'));
  assert.ok(indexHtml.includes('class="threads-strip"'));
  assert.equal((indexHtml.match(/data-thread-pill=/g) || []).length, 2);
  assert.equal((indexHtml.match(/incident/gi) || []).length, 0);

  const permHtml = buildEntryPermalinkHtml(timeline.entries[1], timeline);
  assert.ok(permHtml.includes('property="og:title"'));
  assert.ok(permHtml.includes('assets/shared-ui.js'));

  const rssXml = buildRssXml(timeline);
  assert.equal((rssXml.match(/<item>/g) || []).length, 10);
  assert.ok(widget.scoreboard.some((s) => s.key === 'cotisations_pct' && s.value === 53));
});

test('apps-script/publish.gs enforces @OnlyCurrentDoc, strips drafts/inbox, and commits atomically', async () => {
  const src = await fs.readFile('apps-script/publish.gs', 'utf8');
  assert.ok(src.trimStart().startsWith('/**\n * @OnlyCurrentDoc'));

  const calls = [];
  let sameTree = false;
  const mockRes = (code, obj) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(obj) });
  const sandbox = {
    Utilities: {
      formatDate: (d, _tz, fmt) => (fmt === 'yyyy-MM-dd' ? d.toISOString().slice(0, 10) : d.toISOString().slice(0, 19) + 'Z'),
      newBlob: (text) => ({ getBytes: () => Buffer.from(text, 'utf8') }),
      base64Encode: (buf) => Buffer.from(buf).toString('base64'),
    },
    UrlFetchApp: {
      fetch(url, opts) {
        const p = url.replace('https://api.github.com', '');
        calls.push({ method: opts.method.toUpperCase(), path: p });
        if (p.includes('/git/ref/heads/')) return mockRes(200, { object: { sha: 'c1' } });
        if (p.includes('/git/commits/c1')) return mockRes(200, { tree: { sha: 't1' } });
        if (p.endsWith('/git/blobs')) return mockRes(201, { sha: `b${calls.length}` });
        if (p.endsWith('/git/trees')) return mockRes(201, { sha: sameTree ? 't1' : 't2' });
        if (p.endsWith('/git/commits')) return mockRes(201, { sha: 'c2' });
        if (opts.method === 'patch') return mockRes(200, { object: { sha: 'c2' } });
        return mockRes(404, { message: 'unexpected' });
      },
    },
  };

  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'apps-script/publish.gs' });

  const tpl = sandbox.getStarterTemplateData_();
  tpl.entries.rows[1][2] = new Date('2026-10-10T00:00:00Z');
  const mockSs = {
    getSpreadsheetTimeZone: () => 'Europe/Paris',
    getSheetByName: (name) => (tpl[name] ? { getDataRange: () => ({ getValues: () => tpl[name].rows }) } : null),
  };

  const exported = sandbox.buildPublishedExport_(mockSs);
  assert.equal(exported.ok, true);
  assert.equal(exported.stats.publishedEntries, 6);
  assert.equal(exported.stats.excludedDrafts, 1);
  assert.equal('inbox.csv' in exported.files, false);
  assert.equal(exported.files['entries.csv'].includes('2026-12-brouillon-exemple'), false);

  const pushRes = sandbox.commitFilesAtomically_('dtoma/fuites', 'main', 'data', exported.files, 'tok', 'msg');
  assert.deepEqual({ ...pushRes }, { changed: true, sha: 'c2' });
  assert.equal(calls.filter((c) => c.path.endsWith('/git/blobs')).length, 5);

  calls.length = 0;
  sameTree = true;
  const noopRes = sandbox.commitFilesAtomically_('dtoma/fuites', 'main', 'data', exported.files, 'tok', 'noop');
  assert.deepEqual({ ...noopRes }, { changed: false, sha: 'c1' });
  assert.equal(calls.some((c) => c.method === 'PATCH'), false);
});
