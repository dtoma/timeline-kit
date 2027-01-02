#!/usr/bin/env node
/**
 * TimelineKit Multi-Timeline Static Site Builder.
 *
 * Scans timelines/<slug>/ folders, compiles & builds each timeline into public/<slug>/,
 * and generates a broadsheet directory hub at public/index.html + public/timelines.json.
 *
 * Usage:
 *   node scripts/build-all.mjs --timelines-dir timelines --out public [--write-cname]
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { buildHubHtml } from './lib/render-hub.mjs';
import { buildEntryPermalinkHtml, buildIndexHtml, buildRssXml } from './lib/render-pages.mjs';
import { buildWidgetHtml } from './lib/render-widget.mjs';
import { compileTimeline } from './sheets-adapter.mjs';

const REQUIRED_TABS = ['config', 'metrics', 'entries', 'sources', 'glossary'];
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const STATIC_ASSETS = [
  ['src/styles/theme.css', 'assets/theme.css'],
  ['src/styles/widget.css', 'assets/widget.css'],
  ['src/scripts/shared-ui.js', 'assets/shared-ui.js'],
  ['src/scripts/widget-app.js', 'assets/widget-app.js'],
  ['src/scripts/embed.js', 'embed.js'],
];

async function maybeWriteCname(siteUrl, outDir) {
  try {
    const host = new URL(siteUrl).hostname;
    if (host && !host.endsWith('.github.io') && !host.endsWith('.example.fr') && !host.endsWith('.example.com')) {
      await fs.writeFile(path.join(outDir, 'CNAME'), `${host}\n`, 'utf8');
      console.log(`Wrote ${path.join(outDir, 'CNAME')} (${host})`);
    }
  } catch {
    // Ignore invalid URL
  }
}

function minifyCss(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s*([{}:;,>~])\s*/g, '$1')
    .replace(/;\}/g, '}')
    .replace(/\s+/g, ' ')
    .trim();
}

async function copyStaticAsset(src, dest) {
  if (src.endsWith('.css')) {
    const raw = await fs.readFile(src, 'utf8');
    await fs.writeFile(dest, minifyCss(raw) + '\n', 'utf8');
    return;
  }
  await fs.copyFile(src, dest);
}

export async function buildSingleTimelineSite(timeline, widget, outDir, { hubUrl = '', writeCname = false, clean = true } = {}) {
  if (clean) {
    await fs.rm(outDir, { recursive: true, force: true });
  }
  await fs.mkdir(path.join(outDir, 'assets'), { recursive: true });
  await fs.mkdir(path.join(outDir, 'e'), { recursive: true });

  await Promise.all(STATIC_ASSETS.map(([src, dest]) => copyStaticAsset(src, path.join(outDir, dest))));

  await Promise.all([
    fs.writeFile(path.join(outDir, 'timeline.json'), JSON.stringify(timeline, null, 2) + '\n', 'utf8'),
    fs.writeFile(path.join(outDir, 'widget.json'), JSON.stringify(widget, null, 2) + '\n', 'utf8'),
    fs.writeFile(path.join(outDir, 'index.html'), buildIndexHtml(timeline, { hubUrl }), 'utf8'),
    fs.writeFile(path.join(outDir, 'widget.html'), buildWidgetHtml(widget, timeline), 'utf8'),
    fs.writeFile(path.join(outDir, 'rss.xml'), buildRssXml(timeline), 'utf8'),
    fs.writeFile(path.join(outDir, '.nojekyll'), '', 'utf8'),
  ]);

  await Promise.all(
    timeline.entries.map(async (entry) => {
      const entryDir = path.join(outDir, 'e', entry.id);
      await fs.mkdir(entryDir, { recursive: true });
      await fs.writeFile(path.join(entryDir, 'index.html'), buildEntryPermalinkHtml(entry, timeline), 'utf8');
    })
  );

  if (writeCname && timeline.config.siteUrl) {
    await maybeWriteCname(timeline.config.siteUrl, outDir);
  }
}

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
    if (!dirent.isDirectory() || !SLUG_RE.test(dirent.name)) continue;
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
  await Promise.all([
    copyStaticAsset('src/styles/theme.css', path.join(out, 'assets/theme.css')),
    fs.copyFile('src/scripts/shared-ui.js', path.join(out, 'assets/shared-ui.js')),
    fs.writeFile(path.join(out, '.nojekyll'), '', 'utf8'),
  ]);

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
    console.log(`Built ${out}/${slug}/ (${timeline.entries.length} entries)`);
  }

  await fs.writeFile(path.join(out, 'index.html'), buildHubHtml(siteConfig, built), 'utf8');
  const collectionBySlug = new Map();
  const collectionsMeta = Array.isArray(siteConfig.collections)
    ? siteConfig.collections.map((c) => {
        for (const s of c.slugs || []) collectionBySlug.set(s, c.id);
        return {
          id: c.id,
          title: c.title,
          subtitle: c.subtitle || null,
          slugs: (c.slugs || []).filter((s) => built.some((b) => b.slug === s)),
        };
      })
    : [];
  const directoryIndex = {
    generatedAt: new Date().toISOString(),
    title: siteConfig.title,
    subtitle: siteConfig.subtitle,
    siteUrl: siteConfig.siteUrl || null,
    ...(collectionsMeta.length > 0 ? { collections: collectionsMeta } : {}),
    timelines: built.map(({ slug, timeline }) => ({
      slug,
      path: `${slug}/`,
      title: timeline.config.title,
      subtitle: timeline.config.subtitle || null,
      accentColor: timeline.config.accentColor,
      collection: collectionBySlug.get(slug) || null,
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
