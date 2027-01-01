#!/usr/bin/env node
/**
 * Multi-Timeline Subfolder Orchestrator.
 *
 * Scans timelines/<slug>/ folders, compiles & builds each timeline into public/<slug>/,
 * and generates a broadsheet directory hub at public/index.html + public/timelines.json.
 *
 * Usage:
 *   node scripts/build-all.mjs --timelines-dir timelines --out public [--write-cname]
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { buildSingleTimelineSite, maybeWriteCname } from './build-site.mjs';
import { buildHubHtml } from './lib/render-hub.mjs';
import { compileTimeline } from './sheets-adapter.mjs';

const REQUIRED_TABS = ['config', 'fields', 'entries', 'sources', 'glossary'];
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

async function readSiteConfig(timelinesDir) {
  try {
    return JSON.parse(await fs.readFile(path.join(timelinesDir, 'site.json'), 'utf8'));
  } catch {
    return {
      title: 'Investigative Timelines',
      subtitle: 'Source-backed chronologies built with TimelineKit.',
      locale: 'en-US',
    };
  }
}

async function discoverTimelines(timelinesDir) {
  const entries = await fs.readdir(timelinesDir, { withFileTypes: true });
  const slugs = [];
  for (const dirent of entries) {
    if (!dirent.isDirectory()) continue;
    if (!SLUG_RE.test(dirent.name)) continue;
    try {
      await fs.access(path.join(timelinesDir, dirent.name, 'entries.csv'));
      slugs.push(dirent.name);
    } catch {
      // Skip folders without entries.csv
    }
  }
  return slugs.sort();
}

function parseArgs(argv) {
  const args = { timelinesDir: 'timelines', out: 'public', writeCname: false };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--timelines-dir') args.timelinesDir = argv[++i];
    else if (k === '--out') args.out = argv[++i];
    else if (k === '--write-cname') args.writeCname = true;
    else throw new Error(`Unknown argument: ${k}`);
  }
  return args;
}

export async function buildAllTimelines({ timelinesDir = 'timelines', out = 'public', writeCname = false } = {}) {
  const siteConfig = await readSiteConfig(timelinesDir);
  const slugs = await discoverTimelines(timelinesDir);

  if (slugs.length === 0) {
    throw new Error(`No timeline folders containing entries.csv found under ${timelinesDir}/`);
  }

  await fs.rm(out, { recursive: true, force: true });
  await fs.mkdir(path.join(out, 'assets'), { recursive: true });
  await fs.copyFile('src/styles/theme.css', path.join(out, 'assets/theme.css'));
  await fs.writeFile(path.join(out, '.nojekyll'), '', 'utf8');

  const built = [];
  const rootBaseUrl = (siteConfig.siteUrl || '').replace(/\/+$/, '');

  for (const slug of slugs) {
    const folder = path.join(timelinesDir, slug);
    const rawTabs = {};
    for (const tab of REQUIRED_TABS) {
      rawTabs[tab] = await fs.readFile(path.join(folder, `${tab}.csv`), 'utf8');
    }

    const { timeline, widget, errors, warnings } = compileTimeline(rawTabs, { localDir: folder });
    for (const w of warnings) console.warn(`[WARN:${slug}]  ${w}`);
    for (const e of errors) console.error(`[ERROR:${slug}] ${e}`);
    if (errors.length > 0) {
      throw new Error(`Timeline "${slug}" failed compilation with ${errors.length} error(s).`);
    }

    // Derive canonical subfolder URL from site.json when not explicitly overridden
    if (rootBaseUrl && (!timeline.config.siteUrl || timeline.config.siteUrl.includes('example.'))) {
      timeline.config.siteUrl = `${rootBaseUrl}/${slug}`;
      widget.siteUrl = `${rootBaseUrl}/${slug}`;
    }

    await buildSingleTimelineSite(timeline, widget, path.join(out, slug), {
      hubUrl: '../',
      writeCname: false,
      clean: false,
    });

    built.push({ slug, timeline, widget });
    console.log(`Built ${out}/${slug}/ (${timeline.entries.length} entries, ${timeline.threads.length} thread(s))`);
  }

  // Write root hub directory page & JSON index
  await fs.writeFile(path.join(out, 'index.html'), buildHubHtml(siteConfig, built), 'utf8');
  const directoryIndex = {
    generatedAt: new Date().toISOString(),
    title: siteConfig.title,
    subtitle: siteConfig.subtitle,
    siteUrl: siteConfig.siteUrl || null,
    timelines: built.map(({ slug, timeline }) => ({
      slug,
      path: `${slug}/`,
      title: timeline.config.title,
      subtitle: timeline.config.subtitle || null,
      accentColor: timeline.config.accentColor,
      entryCount: timeline.entries.length,
      dateRange: timeline.stats.dateRange,
      metrics: timeline.stats.metrics,
    })),
  };
  await fs.writeFile(path.join(out, 'timelines.json'), JSON.stringify(directoryIndex, null, 2) + '\n', 'utf8');

  if (writeCname && siteConfig.siteUrl) {
    await maybeWriteCname(siteConfig.siteUrl, out);
  }

  console.log(`Built hub in ${out}/index.html (${built.length} timeline(s): ${slugs.join(', ')})`);
  return { siteConfig, built };
}

async function main() {
  const args = parseArgs(process.argv);
  await buildAllTimelines(args);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
