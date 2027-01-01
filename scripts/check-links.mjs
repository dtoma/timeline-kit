#!/usr/bin/env node
/**
 * Weekly External Citation Link-Health & Wayback Lookup Checker (zero dependencies).
 *
 * Classifies links cleanly so anti-bot 403/429 responses don't trigger false alarms:
 *   - BROKEN: HTTP 404, 410, 5xx, or DNS/network failure (triggers non-zero exit if --fail-on-broken)
 *   - SOFT_BLOCK: HTTP 401, 403, 429 (common on Cloudflare/press paywalls; reported separately)
 *   - OK: HTTP 2xx / 3xx
 *
 * Usage:
 *   node scripts/check-links.mjs --sources data/sources.csv --report dist/link-report.md [--wayback] [--fail-on-broken]
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { parseCsv, rowsToObjects } from './lib/csv.mjs';

const USER_AGENT = 'TimelineKit-LinkChecker/1.0 (+https://github.com)';

async function fetchWithTimeout(url, method, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method,
      redirect: 'follow',
      signal: ctrl.signal,
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/pdf,*/*;q=0.8' },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function checkUrl(url) {
  try {
    let res = await fetchWithTimeout(url, 'HEAD');
    if (res.status === 405 || res.status === 403 || res.status === 400) {
      res = await fetchWithTimeout(url, 'GET');
      // Drain/cancel body to avoid hanging sockets
      res.body?.cancel?.().catch(() => {});
    }
    if (res.status >= 200 && res.status < 400) return { state: 'ok', status: res.status };
    if ([401, 403, 429].includes(res.status)) return { state: 'soft_block', status: res.status };
    return { state: 'broken', status: res.status };
  } catch (err) {
    return { state: 'broken', status: err.name === 'AbortError' ? 'TIMEOUT' : err.code || 'NETWORK_ERROR' };
  }
}

async function lookupWayback(url) {
  try {
    const res = await fetchWithTimeout(`https://archive.org/wayback/available?url=${encodeURIComponent(url)}`, 'GET', 10000);
    if (!res.ok) return null;
    const json = await res.json();
    const snap = json?.archived_snapshots?.closest;
    return snap?.available && snap?.url ? snap.url : null;
  } catch {
    return null;
  }
}

function parseArgs(argv) {
  const args = { sources: '', report: 'dist/link-report.md', wayback: false, failOnBroken: false };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--sources') args.sources = argv[++i];
    else if (k === '--report') args.report = argv[++i];
    else if (k === '--wayback') args.wayback = true;
    else if (k === '--fail-on-broken') args.failOnBroken = true;
    else throw new Error(`Unknown argument: ${k}`);
  }
  return args;
}

async function discoverSourceFiles(timelinesDir = 'timelines') {
  const files = [];
  try {
    const dirs = await fs.readdir(timelinesDir, { withFileTypes: true });
    for (const d of dirs) {
      if (!d.isDirectory()) continue;
      const p = path.join(timelinesDir, d.name, 'sources.csv');
      try {
        await fs.access(p);
        files.push({ slug: d.name, path: p });
      } catch {}
    }
  } catch {}
  return files.sort((a, b) => a.slug.localeCompare(b.slug));
}

async function main() {
  const args = parseArgs(process.argv);
  const sourceFiles = args.sources
    ? [{ slug: path.basename(path.dirname(args.sources)), path: args.sources }]
    : await discoverSourceFiles('timelines');

  if (sourceFiles.length === 0) {
    throw new Error('No sources.csv files found under timelines/*/.');
  }

  // Deduplicate URLs across all timelines while preserving timeline/entry references
  const byUrl = new Map();
  for (const sf of sourceFiles) {
    const raw = await fs.readFile(sf.path, 'utf8');
    const rows = rowsToObjects(parseCsv(raw)).filter((r) => r.url && /^https?:\/\//i.test(r.url));
    for (const r of rows) {
      const existing = byUrl.get(r.url) ?? { url: r.url, archiveUrl: r.archive_url || '', entries: new Set() };
      if (r.archive_url && !existing.archiveUrl) existing.archiveUrl = r.archive_url;
      if (r.entry_id) existing.entries.add(`${sf.slug}/${r.entry_id}`);
      byUrl.set(r.url, existing);
    }
  }
  const sourcesPath = sourceFiles.map((s) => s.path).join(', ');

  const results = [];
  for (const item of byUrl.values()) {
    const check = await checkUrl(item.url);
    let suggestedArchive = null;
    if (args.wayback && !item.archiveUrl && check.state !== 'ok') {
      suggestedArchive = await lookupWayback(item.url);
    }
    results.push({ ...item, entries: [...item.entries], ...check, suggestedArchive });
  }

  const broken = results.filter((r) => r.state === 'broken');
  const soft = results.filter((r) => r.state === 'soft_block');
  const ok = results.filter((r) => r.state === 'ok');

  const lines = [
    `# Citation Link-Health Report`,
    ``,
    `- **Checked file:** \`${sourcesPath}\``,
    `- **Date (UTC):** ${new Date().toISOString()}`,
    `- **Summary:** ${ok.length} OK · ${soft.length} bot-protected (403/429) · **${broken.length} broken**`,
    ``,
  ];

  if (broken.length > 0) {
    lines.push(`## Broken Links (${broken.length})`, ``, `| Status | Entry ID(s) | URL | Archive / Wayback |`, `| :--- | :--- | :--- | :--- |`);
    for (const b of broken) {
      const arch = b.archiveUrl || b.suggestedArchive || `https://web.archive.org/web/*/${encodeURIComponent(b.url)}`;
      lines.push(`| \`${b.status}\` | ${b.entries.join(', ')} | ${b.url} | [snapshot](${arch}) |`);
    }
    lines.push(``);
  }

  if (soft.length > 0) {
    lines.push(`## Bot-Protected / Paywalled (${soft.length} — manual spot-check only)`, ``);
    for (const s of soft) {
      lines.push(`- \`HTTP ${s.status}\` — ${s.url} (${s.entries.join(', ')})`);
    }
    lines.push(``);
  }

  await fs.mkdir(path.dirname(args.report), { recursive: true });
  await fs.writeFile(args.report, lines.join('\n'), 'utf8');
  console.log(`Checked ${results.length} unique URL(s): ${ok.length} OK, ${soft.length} soft-blocked, ${broken.length} broken -> ${args.report}`);

  if (args.failOnBroken && broken.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
