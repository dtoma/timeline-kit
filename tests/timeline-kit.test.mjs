import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

import { validateTimeline } from '../schema/timeline.schema.mjs';
import { parseCsv, parseDate, parseNumber } from '../scripts/lib/csv.mjs';
import { aggregateMetric, formatLedgerAmount, formatMetric, renderMarkdown } from '../scripts/lib/format.mjs';
import { buildHubHtml } from '../scripts/lib/render-hub.mjs';
import { buildEntryPermalinkHtml, buildIndexHtml, buildRssXml } from '../scripts/lib/render-pages.mjs';
import { buildWidgetHtml } from '../scripts/lib/render-widget.mjs';
import { createTimelineScaffold } from '../scripts/new-timeline.mjs';
import { compileTimeline } from '../scripts/sheets-adapter.mjs';

async function readTabs(dir) {
  const tabs = {};
  for (const name of ['config', 'metrics', 'entries', 'sources', 'glossary']) {
    tabs[name] = await fs.readFile(path.join(dir, `${name}.csv`), 'utf8');
  }
  return tabs;
}

test('csv parser handles multiline quoted fields, escaped quotes, strict errors, and decimals', () => {
  const rows = parseCsv('a,b\n"line 1\nline ""2""","1,4 million"\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[1][0], 'line 1\nline "2"');
  assert.equal(rows[1][1], '1,4 million');
  assert.throws(() => parseCsv('a,b\n"broken "quote"",x\n'));
  assert.equal(parseNumber('53.5'), 53.5);
  assert.equal(parseNumber('53,5'), 53.5);
  assert.equal(parseNumber('−21.6'), -21.6);
  assert.equal(parseNumber('5 000 000'), 5000000);
  assert.equal(parseDate('1945-10-04').precision, 'day');
  assert.equal(parseDate('2024-03').precision, 'month');
  assert.equal(parseDate('1967').precision, 'year');
  assert.equal(parseDate('2024-13-01').valid, false);
});

test('formatMetric, formatLedgerAmount & aggregateMetric support percent, ledgers, and latest aggregation', () => {
  assert.equal(formatMetric(53, 'percent', '', 'en-US'), '53%');
  assert.equal(formatMetric(53.5, 'percent', '', 'en-US'), '53.5%');
  assert.equal(formatMetric(53, 'percent', '', 'fr-FR'), '53 %');
  assert.equal(formatMetric(null, 'percent', '', 'en-US'), '—');

  assert.equal(formatLedgerAmount(644.5, '€B'), '€644.5B');
  assert.equal(formatLedgerAmount(-21.6, '€B', { signed: true }), '−€21.6B');
  assert.equal(formatLedgerAmount(1.2, '€B', { signed: true }), '+€1.2B');
  assert.equal(formatLedgerAmount(46.5, 'B F'), '46.5B F');
  assert.equal(formatLedgerAmount(480, 'M F', { signed: true }), '+480M F');

  const sampleEntries = [
    { id: 'c', date: '2026-10-27', metrics: { cotisations_pct: 53 } },
    { id: 'a', date: '1945-10-04', metrics: { cotisations_pct: null } },
    { id: 'b', date: '1990-12-29', metrics: { cotisations_pct: 90 } },
  ];
  assert.equal(aggregateMetric(sampleEntries, { key: 'cotisations_pct', aggregation: 'latest' }), 53);
  assert.equal(aggregateMetric(sampleEntries.slice(1), { key: 'cotisations_pct', aggregation: 'latest' }), 90);
  assert.equal(aggregateMetric([sampleEntries[1]], { key: 'cotisations_pct', aggregation: 'latest' }), null);
});

test('renderMarkdown escapes HTML, blocks javascript: links, and applyGlossary links only first occurrence', () => {
  const glossary = [{ term: 'CNIL', aliases: [], definitionMd: 'French regulator.', url: 'https://www.cnil.fr/en/home' }];
  const html = renderMarkdown(
    'See `CNIL`, [bad](javascript:alert(1)), and [CNIL](https://www.cnil.fr/) then CNIL and again CNIL <script>alert(1)</script>.',
    glossary
  );
  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('javascript:'), false);
  assert.equal((html.match(/class="glossary-term"/g) || []).length, 1);
});

test('timelines/fuites compiles cleanly under Zod schema 2.0 and renders minimal timeline + widget', async () => {
  const raw = await readTabs('timelines/fuites');
  const { timeline, widget, errors, warnings } = compileTimeline(raw, { localDir: 'timelines/fuites' });

  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  assert.deepEqual(validateTimeline(timeline), []);
  assert.equal(timeline.schemaVersion, '2.0');
  assert.equal(timeline.config.locale, 'en-US');
  assert.equal(timeline.entries.length, 19);
  assert.equal(timeline.stats.metrics.records_exposed, 116300000);
  assert.equal(timeline.stats.metrics.cnil_fine_eur, 6500000);
  assert.equal('tags' in timeline.entries[0], false);
  assert.equal(timeline.entries.every((e) => e.cardKind === 'event' && e.ledger === null), true);

  // Zod privacy check blocks draft entries from published builds
  const leaked = structuredClone(timeline);
  leaked.entries[0].status = 'draft';
  assert.ok(validateTimeline(leaked).some((e) => e.includes('privacy:')));

  const indexHtml = buildIndexHtml(timeline, { hubUrl: '../' });
  assert.ok(indexHtml.includes('← All timelines'));
  assert.ok(indexHtml.includes('assets/shared-ui.js'));
  assert.ok(indexHtml.includes('class="thesis-box"'));
  assert.ok(indexHtml.includes('<details class="thesis-drawer">'));
  assert.ok(indexHtml.includes('<h3>Key official audits &amp; reports</h3>'));
  assert.ok(indexHtml.includes('43M'));
  assert.ok(indexHtml.includes('€5,000,000'));
  assert.equal(indexHtml.includes('class="scoreboard"'), false);
  assert.equal(indexHtml.includes('<footer'), false);
  assert.equal(indexHtml.includes('<dialog'), false);
  assert.equal(indexHtml.includes('timeline-app.js'), false);
  assert.equal(indexHtml.includes('search-input'), false);
  assert.equal(indexHtml.includes('data-facet-select'), false);
  assert.equal(indexHtml.includes('entry-tags'), false);

  const widgetHtml = buildWidgetHtml(widget, timeline);
  assert.ok(widgetHtml.includes('assets/widget.css'));
  assert.ok(widgetHtml.includes('assets/widget-app.js'));
  assert.equal(widget.scoreboard.length, 0);
});

test('timelines/secu validates chronological asc sort, fiscal ledger snapshots, 53% metric, permalinks, and RSS', async () => {
  const raw = await readTabs('timelines/secu');
  const { timeline, widget, errors, warnings } = compileTimeline(raw, { localDir: 'timelines/secu' });

  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  assert.equal(timeline.schemaVersion, '2.0');
  assert.equal(timeline.config.locale, 'en-US');
  assert.equal(timeline.entries.length, 19);
  assert.equal(timeline.entries[0].date, '1944-03-15');
  assert.equal(timeline.entries.at(-1).date, '2027-04-11');
  assert.equal(timeline.stats.metrics.cotisations_pct, 53);

  assert.ok(timeline.entries.some((e) => e.id === '2023-04-14-borne-pension-reform'));
  assert.ok(timeline.entries.some((e) => e.id === '2026-12-30-lfss-2027-cor-demographics'));
  assert.ok(timeline.entries.some((e) => e.id === '2027-04-11-election-secu-pension-stakes'));

  const snapshots = timeline.entries.filter((e) => e.cardKind === 'ledger');
  assert.equal(snapshots.length, 4);
  const surplus2001 = timeline.entries.find((e) => e.id === '2001-12-31-return-to-surplus');
  assert.equal(surplus2001.ledger.status, 'surplus');
  assert.equal(surplus2001.ledger.balance, 1.2);
  assert.equal(surplus2001.ledger.gapPct, 0.5);

  const latest2025 = timeline.entries.find((e) => e.id === '2026-10-27-80-year-tally-53-pct-contributions');
  assert.equal(latest2025.ledger.status, 'deficit');
  assert.equal(latest2025.ledger.moneyIn, 644.5);
  assert.equal(latest2025.ledger.moneyOut, 666);
  assert.equal(latest2025.ledger.balance, -21.6);
  assert.equal(latest2025.ledger.gapPct, -3.2);

  const indexHtml = buildIndexHtml(timeline, { hubUrl: '../' });
  assert.ok(indexHtml.includes('53%'));
  assert.equal(indexHtml.includes('class="scoreboard"'), false);
  assert.equal(indexHtml.includes('<footer'), false);
  assert.equal(indexHtml.includes('<dialog'), false);
  assert.ok(indexHtml.includes('class="thesis-box"'));
  assert.ok(indexHtml.includes('<details class="thesis-drawer">'));
  assert.ok(indexHtml.includes('class="ledger-box" data-ledger-status="surplus"'));
  assert.ok(indexHtml.includes('class="ledger-box" data-ledger-status="deficit"'));
  assert.ok(indexHtml.includes('data-entry-kind="outlook"'));
  assert.ok(indexHtml.includes('Fiscal snapshot'));
  assert.ok(indexHtml.includes('<h3>Key studies &amp; further reading</h3>'));
  assert.ok(indexHtml.includes('<h3>Modern research &amp; reform paths (upgrading the 1945 model)</h3>'));
  assert.match(indexHtml, /<ul>\s*<li>/);
  assert.equal(indexHtml.includes('data-thread-pill'), false);

  const permHtml = buildEntryPermalinkHtml(surplus2001, timeline);
  assert.ok(permHtml.includes('property="og:title"'));
  assert.ok(permHtml.includes('assets/shared-ui.js'));
  assert.ok(permHtml.includes('+€1.2B'));
  assert.equal(permHtml.includes('<footer'), false);

  const rssXml = buildRssXml(timeline);
  assert.equal((rssXml.match(/<item>/g) || []).length, 19);
  assert.equal(widget.scoreboard.length, 0);
});

test('timelines/macro validates 41 chronological entries, Consensus/Divergence/Outlook pills, Academic badges, and RSS', async () => {
  const raw = await readTabs('timelines/macro');
  const { timeline, widget, errors, warnings } = compileTimeline(raw, { localDir: 'timelines/macro' });

  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  assert.deepEqual(validateTimeline(timeline), []);
  assert.equal(timeline.entries.length, 41);
  assert.equal(timeline.entries[0].date, '1873');
  assert.equal(timeline.entries.at(-1).date, '2027-04-11');
  assert.ok(timeline.entries.some((e) => e.id === '2009-stiglitz-sen-fitoussi-beyond-gdp'));
  assert.ok(timeline.entries.some((e) => e.id === '2023-05-pisani-ferry-mahfouz-climate-macro'));
  assert.ok(timeline.entries.some((e) => e.id === '2026-07-beyond-gdp-france-vs-g7-balance-sheet'));
  assert.ok(timeline.entries.some((e) => e.id === '2026-10-nobel-hall-woodford-microfoundations'));
  assert.ok(timeline.entries.some((e) => e.id === '2027-04-blueprint-center-right-consolidation'));
  assert.ok(timeline.entries.some((e) => e.id === '2027-04-blueprint-national-protectionism-rn'));
  assert.ok(timeline.entries.some((e) => e.id === '2027-04-blueprint-eu-social-democracy-glucksmann'));
  assert.ok(timeline.entries.some((e) => e.id === '2027-04-blueprint-ecological-planning-lfi'));

  const indexHtml = buildIndexHtml(timeline, { hubUrl: '../' });
  assert.ok(indexHtml.includes('data-entry-kind="consensus"'));
  assert.ok(indexHtml.includes('data-entry-kind="divergence"'));
  assert.ok(indexHtml.includes('data-entry-kind="outlook"'));
  assert.ok(indexHtml.includes('<span class="entity-pill" data-kind="consensus">Consensus</span>'));
  assert.ok(indexHtml.includes('<span class="entity-pill" data-kind="divergence">Divergence</span>'));
  assert.ok(indexHtml.includes('<span class="entity-pill" data-kind="outlook">Outlook</span>'));
  assert.ok(indexHtml.includes('<span class="source-badge" data-kind="academic">Academic</span>'));
  assert.ok(indexHtml.includes('<details class="thesis-drawer">'));
  assert.equal(indexHtml.includes('<footer'), false);
  assert.equal(widget.scoreboard.length, 0);

  const rssXml = buildRssXml(timeline);
  assert.equal((rssXml.match(/<item>/g) || []).length, 41);
});

test('timelines/atom validates 32 chronological entries, Outlook cards, thesis drawer, and RSS', async () => {
  const raw = await readTabs('timelines/atom');
  const { timeline, widget, errors, warnings } = compileTimeline(raw, { localDir: 'timelines/atom' });

  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  assert.deepEqual(validateTimeline(timeline), []);
  assert.equal(timeline.entries.length, 32);
  assert.equal(timeline.entries[0].date, '1945-10-18');
  assert.equal(timeline.entries.at(-1).date, '2027-04-11');
  assert.ok(timeline.entries.some((e) => e.id === '1974-03-06-messmer-plan'));
  assert.ok(timeline.entries.some((e) => e.id === '1997-06-19-superphenix-shutdown'));
  assert.ok(timeline.entries.some((e) => e.id === '2015-04-07-flamanville-vessel-and-weld-crisis'));
  assert.ok(timeline.entries.some((e) => e.id === '2021-10-25-rte-energy-futures-2050'));
  assert.ok(timeline.entries.some((e) => e.id === '2024-06-20-iter-fusion-reset-vs-private-boom'));
  assert.ok(timeline.entries.some((e) => e.id === '2025-11-15-renewables-boom-grid-and-negative-prices'));
  assert.ok(timeline.entries.some((e) => e.id === '2026-02-11-localized-solar-heat-pumps-and-resilience'));
  assert.ok(timeline.entries.some((e) => e.id === '2026-07-13-germany-energiewende-dunkelflaute-test'));
  assert.ok(timeline.entries.some((e) => e.id === '2026-12-01-eu-grids-package-and-energy-union-friction'));
  assert.ok(timeline.entries.some((e) => e.id === '2026-12-03-smr-shakeout-nuward-naarea-france-2030'));
  assert.ok(timeline.entries.some((e) => e.id === '2026-12-10-edf-epr2-fid-72-8b'));
  assert.ok(timeline.entries.some((e) => e.id === '2027-04-11-energy-lfi-melenchon-100-renewables'));

  const indexHtml = buildIndexHtml(timeline, { hubUrl: '../' });
  assert.ok(indexHtml.includes('data-entry-kind="outlook"'));
  assert.ok(indexHtml.includes('<span class="entity-pill" data-kind="outlook">Outlook</span>'));
  assert.ok(indexHtml.includes('<details class="thesis-drawer">'));
  assert.equal(indexHtml.includes('class="scoreboard"'), false);
  assert.equal(indexHtml.includes('<footer'), false);
  assert.equal(widget.scoreboard.length, 0);

  const rssXml = buildRssXml(timeline);
  assert.equal((rssXml.match(/<item>/g) || []).length, 32);
});

test('apps-script/publish.gs enforces @OnlyCurrentDoc, strips drafts/inbox, and commits metrics.csv atomically', async () => {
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
  tpl.entries.rows[1][2] = new Date('2026-01-22T00:00:00Z');
  const mockSs = {
    getSpreadsheetTimeZone: () => 'UTC',
    getSheetByName: (name) => (tpl[name] ? { getDataRange: () => ({ getValues: () => tpl[name].rows }) } : null),
  };

  const exported = sandbox.buildPublishedExport_(mockSs);
  assert.equal(exported.ok, true);
  assert.equal(exported.stats.publishedEntries, 2);
  assert.equal(exported.stats.excludedDrafts, 1);
  assert.equal('metrics.csv' in exported.files, true);
  assert.equal('fields.csv' in exported.files, false);
  assert.equal('inbox.csv' in exported.files, false);
  assert.equal(exported.files['entries.csv'].includes('2026-12-draft-example'), false);
  assert.equal(exported.files['config.csv'].includes('thesis_md'), true);

  const pushRes = sandbox.commitFilesAtomically_('dtoma/timeline-kit', 'main', 'timelines/fuites', exported.files, 'tok', 'msg');
  assert.deepEqual({ ...pushRes }, { changed: true, sha: 'c2' });
  assert.equal(calls.filter((c) => c.path.endsWith('/git/blobs')).length, 5);

  calls.length = 0;
  sameTree = true;
  const noopRes = sandbox.commitFilesAtomically_('dtoma/timeline-kit', 'main', 'timelines/fuites', exported.files, 'tok', 'noop');
  assert.deepEqual({ ...noopRes }, { changed: false, sha: 'c1' });
  assert.equal(calls.some((c) => c.method === 'PATCH'), false);
});

test('new-timeline scaffold generates valid minimalist CSVs (with and without ledgers) and guards against overwrites', async () => {
  const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'timeline-kit-scaffold-'));
  try {
    await fs.writeFile(
      path.join(tmpBase, 'site.json'),
      JSON.stringify({ siteUrl: 'https://timelines.dpmt.blog', locale: 'en-US', authorName: 'dtoma', authorUrl: 'https://dpmt.blog' }),
      'utf8'
    );

    const basic = await createTimelineScaffold({ slug: 'energy-grid', title: 'French Energy Grid', sort: 'asc', accent: '#1E3A5F', baseDir: tmpBase });
    assert.equal(basic.siteUrl, 'https://timelines.dpmt.blog/energy-grid');
    const basicCompiled = compileTimeline(await readTabs(basic.targetDir), { localDir: basic.targetDir });
    assert.deepEqual(basicCompiled.errors, []);
    assert.deepEqual(basicCompiled.warnings, []);
    assert.deepEqual(validateTimeline(basicCompiled.timeline), []);
    assert.equal(basicCompiled.timeline.entries.length, 1);
    assert.equal(basicCompiled.timeline.config.defaultSort, 'asc');
    assert.ok(buildIndexHtml(basicCompiled.timeline, { hubUrl: '../' }).includes('<details class="thesis-drawer">'));

    const withLedgers = await createTimelineScaffold({ slug: 'budget-watch', ledgers: true, baseDir: tmpBase });
    const ledgerCompiled = compileTimeline(await readTabs(withLedgers.targetDir), { localDir: withLedgers.targetDir });
    assert.deepEqual(ledgerCompiled.errors, []);
    assert.deepEqual(ledgerCompiled.warnings, []);
    assert.equal(ledgerCompiled.timeline.entries[0].ledger.status, 'surplus');
    assert.equal(ledgerCompiled.timeline.entries[0].ledger.balance, 2);

    await assert.rejects(() => createTimelineScaffold({ slug: 'energy-grid', baseDir: tmpBase }), /already exists/i);
    await assert.rejects(() => createTimelineScaffold({ slug: 'Bad Slug!', baseDir: tmpBase }), /Invalid slug/i);
  } finally {
    await fs.rm(tmpBase, { recursive: true, force: true });
  }
});

test('all 8 new 2027 election timelines compile cleanly with Outlook cards and verified English Wikipedia section links', async () => {
  const slugs = ['prod', 'overton', 'logement', 'ecole', 'instit', 'defense', 'sante', 'immig'];
  for (const slug of slugs) {
    const dir = path.join('timelines', slug);
    const raw = await readTabs(dir);
    const { timeline, errors, warnings } = compileTimeline(raw, { localDir: dir });

    assert.deepEqual(errors, [], `${slug} compile errors`);
    assert.deepEqual(warnings, [], `${slug} compile warnings`);
    assert.deepEqual(validateTimeline(timeline), [], `${slug} schema errors`);
    assert.ok(timeline.entries.length >= 15, `${slug} expected >= 15 entries, got ${timeline.entries.length}`);

    const outlookCount = timeline.entries.filter((e) => /^Outlook\s*·/i.test(e.entity || '')).length;
    assert.equal(outlookCount, 5, `${slug} expected 5 Outlook cards, got ${outlookCount}`);

    const wikiRefLinks = timeline.entries
      .flatMap((e) => e.sources)
      .filter((s) => s.kind === 'reference' && s.url.includes('en.wikipedia.org/wiki/') && s.url.includes('#'));
    assert.ok(wikiRefLinks.length >= 8, `${slug} expected >= 8 Wikipedia #section reference links, got ${wikiRefLinks.length}`);

    const indexHtml = buildIndexHtml(timeline, { hubUrl: '../' });
    assert.ok(indexHtml.includes('<details class="thesis-drawer">'), `${slug} missing thesis drawer`);
    assert.ok(indexHtml.includes('data-entry-kind="outlook"'), `${slug} missing outlook card styling`);
    assert.equal(indexHtml.includes('<footer'), false, `${slug} should remain minimalist without footer`);
    assert.equal(/data-definition="[^"]*<button/i.test(indexHtml), false, `${slug} contains nested glossary button inside data-definition`);

    const rssXml = buildRssXml(timeline);
    assert.equal((rssXml.match(/<item>/g) || []).length, timeline.entries.length, `${slug} RSS item count mismatch`);
  }
});

test('applyGlossary never injects a button inside another term data-definition attribute', () => {
  const html = renderMarkdown('Arcom oversees TNT licenses.', [
    { term: 'Arcom', aliases: [], definitionMd: 'Regulator overseeing TNT licenses.', url: 'https://example.org/arcom' },
    { term: 'TNT', aliases: [], definitionMd: 'Digital terrestrial television.', url: 'https://example.org/tnt' },
  ]);
  assert.equal(/data-definition="[^"]*<button/i.test(html), false);
  assert.equal((html.match(/<button\b/g) || []).length, 2);
});

test('buildHubHtml supports grouped collections (h1->h2->h3) and backward-compatible flat layout', () => {
  const makeItem = (slug, title, accentColor) => ({
    slug,
    timeline: {
      config: { title, subtitle: `${title} sub`, locale: 'en-US', accentColor },
      metrics: [],
      stats: { dateRange: { earliest: '1950-01-01', latest: '2027-04-11' }, metrics: {} },
    },
  });

  const built = [
    makeItem('macro', 'Macroeconomic Consensus', '#1F4B8F'),
    makeItem('secu', 'Social Security', '#8B1E1E'),
    makeItem('fuites', 'French Public-Service Breaches', '#333333'),
    makeItem('extra', 'Unassigned Timeline', '#445566'),
  ];

  const groupedHtml = buildHubHtml(
    {
      title: 'Investigative Timelines',
      subtitle: 'Hub subtitle',
      locale: 'en-US',
      collections: [
        {
          id: 'election-2027',
          title: '2027 French Presidential Election',
          subtitle: 'Election group',
          synthesisMd: '### Summary\n\nCross-cutting findings.\n\n- **Camp A:** Plan summary.',
          slugs: ['secu', 'macro'],
        },
        { id: 'investigations', title: 'Other Investigations', subtitle: 'Standalone', slugs: ['fuites'] },
      ],
    },
    built
  );

  assert.ok(groupedHtml.includes('id="collection-election-2027"'));
  assert.ok(groupedHtml.includes('class="hub-synthesis"'));
  assert.ok(groupedHtml.includes('<h3>Summary</h3>'));
  assert.ok(groupedHtml.includes('<li><strong>Camp A:</strong> Plan summary.</li>'));
  assert.ok(groupedHtml.includes('id="collection-investigations"'));
  assert.ok(groupedHtml.includes('id="collection-other"'));
  assert.ok(groupedHtml.indexOf('href="secu/"') < groupedHtml.indexOf('href="macro/"'));
  assert.ok(groupedHtml.includes('<h2 id="heading-election-2027" class="hub-section-title">2027 French Presidential Election</h2>'));
  assert.ok(groupedHtml.includes('<h3 class="hub-card-title"><a href="secu/">Social Security</a></h3>'));

  const flatHtml = buildHubHtml({ title: 'Investigative Timelines', locale: 'en-US' }, built);
  assert.equal(flatHtml.includes('class="hub-section"'), false);
  assert.ok(flatHtml.includes('<h2 class="hub-card-title"><a href="macro/">Macroeconomic Consensus</a></h2>'));
});
