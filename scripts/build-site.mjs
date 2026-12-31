#!/usr/bin/env node
/**
 * TimelineKit Static Site Orchestrator CLI.
 * Reads compiled timeline.json + widget.json and emits public/ using scripts/lib/.
 *
 * Usage:
 *   node scripts/build-site.mjs \
 *     --data dist/timeline.json \
 *     --widget dist/widget.json \
 *     --out public [--write-cname]
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { buildEntryPermalinkHtml, buildIndexHtml, buildRssXml } from './lib/render-pages.mjs';
import { buildWidgetHtml } from './lib/render-widget.mjs';

const STATIC_ASSETS = [
  ['src/styles/theme.css', 'assets/theme.css'],
  ['src/styles/widget.css', 'assets/widget.css'],
  ['src/scripts/shared-ui.js', 'assets/shared-ui.js'],
  ['src/scripts/timeline-app.js', 'assets/timeline-app.js'],
  ['src/scripts/widget-app.js', 'assets/widget-app.js'],
  ['src/scripts/embed.js', 'embed.js'],
];

function parseArgs(argv) {
  const args = { data: 'dist/timeline.json', widget: 'dist/widget.json', out: 'public', writeCname: false };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--data') args.data = argv[++i];
    else if (k === '--widget') args.widget = argv[++i];
    else if (k === '--out') args.out = argv[++i];
    else if (k === '--write-cname') args.writeCname = true;
    else throw new Error(`Unknown argument: ${k}`);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv);
  const timeline = JSON.parse(await fs.readFile(args.data, 'utf8'));
  const widget = JSON.parse(await fs.readFile(args.widget, 'utf8'));

  await fs.rm(args.out, { recursive: true, force: true });
  await fs.mkdir(path.join(args.out, 'assets'), { recursive: true });
  await fs.mkdir(path.join(args.out, 'e'), { recursive: true });

  await Promise.all(STATIC_ASSETS.map(([src, dest]) => fs.copyFile(src, path.join(args.out, dest))));

  await Promise.all([
    fs.writeFile(path.join(args.out, 'timeline.json'), JSON.stringify(timeline, null, 2) + '\n', 'utf8'),
    fs.writeFile(path.join(args.out, 'widget.json'), JSON.stringify(widget, null, 2) + '\n', 'utf8'),
    fs.writeFile(path.join(args.out, 'index.html'), buildIndexHtml(timeline), 'utf8'),
    fs.writeFile(path.join(args.out, 'widget.html'), buildWidgetHtml(widget, timeline), 'utf8'),
    fs.writeFile(path.join(args.out, 'rss.xml'), buildRssXml(timeline), 'utf8'),
    fs.writeFile(path.join(args.out, '.nojekyll'), '', 'utf8'),
  ]);

  await Promise.all(
    timeline.entries.map(async (entry) => {
      const entryDir = path.join(args.out, 'e', entry.id);
      await fs.mkdir(entryDir, { recursive: true });
      await fs.writeFile(path.join(entryDir, 'index.html'), buildEntryPermalinkHtml(entry, timeline), 'utf8');
    })
  );

  if (args.writeCname && timeline.config.siteUrl) {
    try {
      const host = new URL(timeline.config.siteUrl).hostname;
      if (host && !host.endsWith('.github.io') && !host.endsWith('.example.fr') && !host.endsWith('.example.com')) {
        await fs.writeFile(path.join(args.out, 'CNAME'), `${host}\n`, 'utf8');
        console.log(`Wrote ${path.join(args.out, 'CNAME')} (${host})`);
      }
    } catch {
      // Ignore invalid URL
    }
  }

  console.log(
    `Built static site in ${args.out}/ (${timeline.entries.length} entry permalinks, widget.html, embed.js, rss.xml, timeline.json)`
  );
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
