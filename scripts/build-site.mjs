#!/usr/bin/env node
/**
 * TimelineKit Single-Timeline Static Site Builder (exportable & CLI-runnable).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { buildEntryPermalinkHtml, buildIndexHtml, buildRssXml } from './lib/render-pages.mjs';
import { buildWidgetHtml } from './lib/render-widget.mjs';

export const STATIC_ASSETS = [
  ['src/styles/theme.css', 'assets/theme.css'],
  ['src/styles/widget.css', 'assets/widget.css'],
  ['src/scripts/shared-ui.js', 'assets/shared-ui.js'],
  ['src/scripts/timeline-app.js', 'assets/timeline-app.js'],
  ['src/scripts/widget-app.js', 'assets/widget-app.js'],
  ['src/scripts/embed.js', 'embed.js'],
];

export async function buildSingleTimelineSite(timeline, widget, outDir, { hubUrl = '', writeCname = false, clean = true } = {}) {
  if (clean) {
    await fs.rm(outDir, { recursive: true, force: true });
  }
  await fs.mkdir(path.join(outDir, 'assets'), { recursive: true });
  await fs.mkdir(path.join(outDir, 'e'), { recursive: true });

  await Promise.all(STATIC_ASSETS.map(([src, dest]) => fs.copyFile(src, path.join(outDir, dest))));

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

export async function maybeWriteCname(siteUrl, outDir) {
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

function parseArgs(argv) {
  const args = { data: 'dist/timeline.json', widget: 'dist/widget.json', out: 'public', hubUrl: '', writeCname: false };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--data') args.data = argv[++i];
    else if (k === '--widget') args.widget = argv[++i];
    else if (k === '--out') args.out = argv[++i];
    else if (k === '--hub-url') args.hubUrl = argv[++i];
    else if (k === '--write-cname') args.writeCname = true;
    else throw new Error(`Unknown argument: ${k}`);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv);
  const timeline = JSON.parse(await fs.readFile(args.data, 'utf8'));
  const widget = JSON.parse(await fs.readFile(args.widget, 'utf8'));
  await buildSingleTimelineSite(timeline, widget, args.out, { hubUrl: args.hubUrl, writeCname: args.writeCname });
  console.log(
    `Built static site in ${args.out}/ (${timeline.entries.length} entry permalinks, widget.html, embed.js, rss.xml, timeline.json)`
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
