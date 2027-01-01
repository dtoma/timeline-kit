#!/usr/bin/env node
/**
 * TimelineKit Static Site & Schema Integrity Verifier.
 *
 * Verifies:
 *   1. Compiled timeline.json conforms to schema/timeline.schema.mjs (Zod)
 *   2. Zero draft/archived entries leaked into public/
 *   3. Every internal href/src across index.html, widget.html, and e/<id>/index.html resolves on disk
 *   4. Open Graph meta tags exist on every permalink page
 *   5. rss.xml is well-formed XML with matching entry count
 *
 * Usage:
 *   node scripts/verify-site.mjs --hub public
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { validateTimeline } from '../schema/timeline.schema.mjs';

async function fileExists(p) {
  try {
    const st = await fs.stat(p);
    return st.isFile() || st.isDirectory();
  } catch {
    return false;
  }
}

async function checkInternalLinks(htmlPath, siteRoot) {
  const html = await fs.readFile(htmlPath, 'utf8');
  const errors = [];
  const attrRe = /\b(?:href|src)="([^"]+)"/g;
  let m;
  while ((m = attrRe.exec(html)) !== null) {
    const raw = m[1].trim();
    if (
      !raw ||
      raw.startsWith('#') ||
      raw.startsWith('http://') ||
      raw.startsWith('https://') ||
      raw.startsWith('mailto:') ||
      raw.startsWith('data:')
    ) {
      continue;
    }
    const cleanRel = raw.split('#')[0].split('?')[0];
    if (!cleanRel) continue;
    const resolved = path.resolve(path.dirname(htmlPath), cleanRel);
    if (!resolved.startsWith(path.resolve(siteRoot))) {
      errors.push(`${path.relative(siteRoot, htmlPath)}: link escapes site root -> "${raw}"`);
      continue;
    }
    let exists = await fileExists(resolved);
    if (exists && cleanRel.endsWith('/')) {
      exists = await fileExists(path.join(resolved, 'index.html'));
    }
    if (!exists) {
      errors.push(`${path.relative(siteRoot, htmlPath)}: broken internal reference "${raw}"`);
    }
  }
  return { html, errors };
}

function checkRssXml(xml, expectedCount) {
  const errors = [];
  if (!xml.startsWith('<?xml version="1.0"')) errors.push('rss.xml: missing XML declaration');
  if (!xml.includes('<rss version="2.0"') || !xml.includes('</rss>')) errors.push('rss.xml: missing <rss> root');
  if (!xml.includes('<channel>') || !xml.includes('</channel>')) errors.push('rss.xml: missing <channel>');
  const itemMatches = xml.match(/<item>/g) || [];
  const closeMatches = xml.match(/<\/item>/g) || [];
  if (itemMatches.length !== closeMatches.length) errors.push('rss.xml: mismatched <item> tags');
  if (itemMatches.length !== expectedCount) {
    errors.push(`rss.xml: expected ${expectedCount} <item> entries, found ${itemMatches.length}`);
  }
  return errors;
}

function parseArgs(argv) {
  const args = { dir: 'public', hub: '' };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--dir') args.dir = argv[++i];
    else if (argv[i] === '--hub') args.hub = argv[++i];
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  return args;
}

export async function verifyHub(hubDir) {
  const errors = [];
  for (const rel of ['index.html', 'timelines.json', 'assets/theme.css', '.nojekyll']) {
    if (!(await fileExists(path.join(hubDir, rel)))) {
      errors.push(`hub missing required file: ${rel}`);
    }
  }
  if (errors.length > 0) return { slugs: [], errors };

  const hubCheck = await checkInternalLinks(path.join(hubDir, 'index.html'), hubDir);
  errors.push(...hubCheck.errors);

  const dirIndex = JSON.parse(await fs.readFile(path.join(hubDir, 'timelines.json'), 'utf8'));
  const slugs = (dirIndex.timelines || []).map((t) => t.slug);
  if (slugs.length === 0) errors.push('hub timelines.json lists 0 timelines');

  for (const slug of slugs) {
    const subErrors = await verifySite(path.join(hubDir, slug), { rootBound: hubDir });
    errors.push(...subErrors.map((e) => `[${slug}] ${e}`));
  }
  return { slugs, errors };
}

export async function verifySite(siteDir, { rootBound = siteDir } = {}) {
  const errors = [];
  const requiredFiles = [
    'index.html',
    'widget.html',
    'embed.js',
    'rss.xml',
    'timeline.json',
    'widget.json',
    '.nojekyll',
    'assets/theme.css',
    'assets/widget.css',
    'assets/shared-ui.js',
    'assets/widget-app.js',
  ];

  for (const rel of requiredFiles) {
    if (!(await fileExists(path.join(siteDir, rel)))) {
      errors.push(`missing required output file: ${rel}`);
    }
  }
  if (errors.length > 0) return errors;

  const timeline = JSON.parse(await fs.readFile(path.join(siteDir, 'timeline.json'), 'utf8'));
  errors.push(...validateTimeline(timeline, { requirePublished: true }));

  const idxCheck = await checkInternalLinks(path.join(siteDir, 'index.html'), rootBound);
  errors.push(...idxCheck.errors);
  const wCheck = await checkInternalLinks(path.join(siteDir, 'widget.html'), rootBound);
  errors.push(...wCheck.errors);

  const publishedIds = new Set((timeline.entries || []).map((e) => e.id));
  for (const entry of timeline.entries || []) {
    const permPath = path.join(siteDir, 'e', entry.id, 'index.html');
    if (!(await fileExists(permPath))) {
      errors.push(`missing permalink page: e/${entry.id}/index.html`);
      continue;
    }
    const pCheck = await checkInternalLinks(permPath, rootBound);
    errors.push(...pCheck.errors);
    if (!pCheck.html.includes('property="og:title"')) errors.push(`e/${entry.id}/index.html: missing og:title`);
    if (!pCheck.html.includes('property="og:description"')) errors.push(`e/${entry.id}/index.html: missing og:description`);
  }

  const eDirs = await fs.readdir(path.join(siteDir, 'e'));
  for (const d of eDirs) {
    if (!publishedIds.has(d)) {
      errors.push(`unexpected directory under e/: "${d}" (not in published entries)`);
    }
  }

  const rss = await fs.readFile(path.join(siteDir, 'rss.xml'), 'utf8');
  errors.push(...checkRssXml(rss, (timeline.entries || []).length));

  return errors;
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.hub) {
    const { slugs, errors } = await verifyHub(args.hub);
    if (errors.length > 0) {
      for (const e of errors) console.error(`[VERIFY FAIL] ${e}`);
      console.error(`\nHub verification failed with ${errors.length} error(s).`);
      process.exit(1);
    }
    console.log(`Verified hub ${args.hub}/ cleanly (${slugs.length} timeline(s): ${slugs.join(', ')}; Zod schema, links, OG & RSS OK).`);
    return;
  }

  const errors = await verifySite(args.dir);
  if (errors.length > 0) {
    for (const e of errors) console.error(`[VERIFY FAIL] ${e}`);
    console.error(`\nSite verification failed with ${errors.length} error(s).`);
    process.exit(1);
  }
  console.log(`Verified ${args.dir}/ cleanly (Zod schema valid, zero broken internal links, OG permalinks & RSS OK).`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
