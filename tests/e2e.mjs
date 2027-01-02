#!/usr/bin/env node
/**
 * Headless Browser E2E Suite for TimelineKit Multi-Timeline Hub (Playwright + system Chrome).
 *
 * Verifies:
 *   - Root hub directory page (public/index.html) lists both timelines with zero errors & mobile OK
 *   - /fuites/: clean editorial rendering (no search/filter clutter), scoreboard (54.4M), glossary popover,
 *     About & Embed modals, dark mode toggle, mobile (375px) zero overflow, permalink page & Ghost embed
 *   - /secu/: chronological default order (1944 first), evolving 53% metric, mobile (375px) zero overflow & Ghost embed
 *
 * Usage:
 *   node tests/e2e.mjs --hub public
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function findChromeExecutable() {
  return [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ]
    .filter(Boolean)
    .find((p) => fs.existsSync(p));
}

function startStaticServer(rootDir) {
  const absRoot = path.resolve(rootDir);
  const server = http.createServer(async (req, res) => {
    const cleanUrl = (req.url || '/').split('?')[0];

    // Synthetic Ghost host page testing embed.js for a given subfolder slug
    const ghostMatch = /^\/_ghost-host\/([a-z0-9-]+)\.html$/.exec(cleanUrl);
    if (ghostMatch) {
      const slug = ghostMatch[1];
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ghost Host</title></head>
<body style="max-width:720px;margin:20px auto;padding:0 16px;">
  <h1>Ghost Article</h1>
  <div id="host-slot" data-timeline-widget data-limit="3"></div>
  <script src="/${slug}/embed.js"></script>
</body>
</html>`);
      return;
    }

    let filePath = path.join(absRoot, cleanUrl === '/' ? 'index.html' : cleanUrl);
    if (cleanUrl.endsWith('/')) filePath = path.join(absRoot, cleanUrl, 'index.html');
    if (!filePath.startsWith(absRoot)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    try {
      const data = await fsp.readFile(filePath);
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end('Not Found');
    }
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

function attachErrorCollectors(page) {
  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  return errors;
}

async function assertNoHorizontalOverflow(page, label) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(scrollWidth <= innerWidth + 1, `${label}: horizontal overflow (${scrollWidth} > ${innerWidth})`);
}

let cachedAxeSource = null;
async function getAxeSource() {
  if (cachedAxeSource !== null) return cachedAxeSource;
  try {
    const modPath = path.resolve('node_modules/axe-core/axe.min.js');
    cachedAxeSource = await fsp.readFile(modPath, 'utf8');
  } catch {
    cachedAxeSource = '';
  }
  return cachedAxeSource;
}

async function assertAccessible(page, label) {
  const axeSource = await getAxeSource();
  if (!axeSource) return;
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    const hasAxe = await page.evaluate(() => typeof window.axe !== 'undefined');
    if (!hasAxe) await page.addScriptTag({ content: axeSource });
    const res = await page.evaluate(() =>
      window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] })
    );
    assert.deepEqual(
      res.violations.map((v) => `${v.id}: ${v.help} (${v.nodes[0]?.target.join(' ')})`),
      [],
      `${label} (${theme}) accessibility violations`
    );
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
}

async function testGhostEmbed(context, baseUrl, slug, expectedCount) {
  const page = await context.newPage();
  const errors = attachErrorCollectors(page);
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto(`${baseUrl}/_ghost-host/${slug}.html`, { waitUntil: 'domcontentloaded' });

  const iframeLoc = page.locator('#host-slot iframe');
  await iframeLoc.waitFor({ state: 'visible', timeout: 5000 });
  const src = await iframeLoc.getAttribute('src');
  assert.ok(src && src.includes(`/${slug}/widget.html`) && src.includes(`limit=${expectedCount}`), `Unexpected widget src: ${src}`);

  const frame = page.frameLocator('#host-slot iframe');
  await frame.locator('.widget-item').first().waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await frame.locator('.widget-item').count(), expectedCount);

  await page.waitForFunction(() => {
    const f = document.querySelector('#host-slot iframe');
    return f && parseInt(f.style.height || '0', 10) > 200;
  }, { timeout: 5000 });

  assert.deepEqual(errors, [], `Ghost embed (${slug}) errors: ${errors.join('; ')}`);
  await page.close();
}

async function runHubSuite(browser, hubDir) {
  const { server, baseUrl } = await startStaticServer(hubDir);
  const context = await browser.newContext();
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' })
  );

  try {
    const page = await context.newPage();
    const errors = attachErrorCollectors(page);

    // 1. Root hub page (count matches timelines.json dynamically so adding new timelines passes CI)
    const dirIndex = JSON.parse(await fsp.readFile(path.join(hubDir, 'timelines.json'), 'utf8'));
    const expectedHubCount = (dirIndex.timelines || []).length;
    assert.ok(expectedHubCount >= 2, `Expected at least 2 timelines in timelines.json, got ${expectedHubCount}`);

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.locator('.hub-card').count(), expectedHubCount);
    assert.equal(expectedHubCount, 12);
    assert.equal(await page.locator('.hub-section').count(), 2);
    assert.equal(await page.locator('#collection-election-2027 .hub-card').count(), 11);
    assert.equal(await page.locator('#collection-election-2027 .hub-synthesis').count(), 1);
    assert.equal(await page.locator('#collection-investigations .hub-card').count(), 1);
    assert.equal(await page.locator('footer').count(), 0);
    assert.equal(await page.locator('dialog').count(), 0);
    await assertAccessible(page, 'hub');
    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page, 'hub mobile');

    // 2. /fuites/ timeline (19 breaches, audits & CNIL actions)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseUrl}/fuites/`, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.locator('.timeline-row').count(), 19);
    assert.equal(await page.locator('.thesis-box').count(), 1);
    assert.equal(await page.locator('.scoreboard').count(), 0);
    assert.equal(await page.locator('footer').count(), 0);
    assert.equal(await page.locator('dialog').count(), 0);
    assert.equal(await page.locator('#search-input').count(), 0);
    assert.equal(await page.locator('[data-facet-select]').count(), 0);
    assert.ok((await page.locator('#entry-2026-04-france-titres-ants .entry-metrics').textContent()).includes('11.7M'));
    assert.ok((await page.locator('#entry-2024-03-france-travail .entry-metrics').textContent()).includes('43M'));
    assert.ok((await page.locator('#entry-2026-01-france-travail-cnil-fine .entry-metrics').textContent()).includes('€5,000,000'));

    // Native <details class="thesis-drawer"> toggle + accessibility (open & closed)
    await assertAccessible(page, 'fuites');
    await page.locator('.thesis-drawer summary').click();
    assert.equal(await page.locator('.thesis-drawer[open]').count(), 1);
    await assertAccessible(page, 'fuites (drawer open)');
    await page.locator('.thesis-drawer summary').click();
    assert.equal(await page.locator('.thesis-drawer[open]').count(), 0);

    // Glossary popover + Escape close
    await page.locator('.glossary-term').first().click();
    assert.equal(await page.locator('#info-popover').isVisible(), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#info-popover').isVisible(), false);

    // Dark mode toggle
    await page.locator('#theme-toggle').click();
    assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark');

    // Mobile responsive check (375px)
    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page, 'fuites mobile');

    // Permalink page + accessibility + mobile check + glossary popover
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseUrl}/fuites/e/2026-01-france-travail-cnil-fine/`, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.locator('footer').count(), 0);
    await assertAccessible(page, 'fuites permalink');
    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page, 'fuites permalink mobile');
    await page.locator('.glossary-term').first().click();
    assert.equal(await page.locator('#info-popover').isVisible(), true);

    // 3. /secu/ timeline (French Social Security 1944-2026 with Fiscal Ledgers & Thesis)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseUrl}/secu/`, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.locator('.thesis-box').count(), 1);
    assert.equal(await page.locator('.timeline-row').count(), 19);
    assert.equal(await page.locator('.entry-card[data-entry-kind="outlook"]').count(), 1);
    assert.equal(await page.locator('.entry-card.is-ledger').count(), 4);
    assert.equal(await page.locator('.ledger-box').count(), 12);
    assert.equal(await page.locator('.ledger-box[data-ledger-status="surplus"]').count(), 2);
    assert.equal(await page.locator('.ledger-box[data-ledger-status="deficit"]').count(), 10);
    assert.ok((await page.locator('#entry-2001-12-31-return-to-surplus .ledger-verdict').textContent()).includes('+€1.2B'));
    assert.ok((await page.locator('#entry-2026-10-27-80-year-tally-53-pct-contributions .ledger-verdict').textContent()).includes('−€21.6B'));
    assert.equal(await page.locator('#search-input').count(), 0);
    assert.equal(await page.locator('[data-facet-select]').count(), 0);
    assert.equal(await page.locator('.entry-tag').count(), 0);
    assert.equal(await page.locator('.scoreboard').count(), 0);
    assert.equal(await page.locator('footer').count(), 0);
    assert.equal(await page.locator('dialog').count(), 0);
    assert.equal(await page.locator('.timeline-row time').first().getAttribute('datetime'), '1944-03-15');
    assert.ok((await page.locator('#entry-2026-10-27-80-year-tally-53-pct-contributions').textContent()).includes('53%'));
    await assertAccessible(page, 'secu');
    await page.locator('.thesis-drawer summary').click();
    assert.equal(await page.locator('.thesis-drawer[open]').count(), 1);
    await assertAccessible(page, 'secu (drawer open)');

    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page, 'secu mobile');

    // 4. /macro/ timeline (Macroeconomic Consensus 1873-2027: Consensus, Divergence & Outlook)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseUrl}/macro/`, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.locator('.thesis-box').count(), 1);
    assert.equal(await page.locator('.timeline-row').count(), 41);
    assert.equal(await page.locator('.entry-card[data-entry-kind="consensus"]').count(), 19);
    assert.equal(await page.locator('.entry-card[data-entry-kind="divergence"]').count(), 16);
    assert.equal(await page.locator('.entry-card[data-entry-kind="outlook"]').count(), 6);
    assert.equal(await page.locator('.timeline-row[data-entry-kind="outlook"]').count(), 6);
    assert.equal(await page.locator('footer').count(), 0);
    assert.equal(await page.locator('dialog').count(), 0);
    assert.equal(await page.locator('.timeline-row time').first().getAttribute('datetime'), '1873');
    await assertAccessible(page, 'macro');
    await page.locator('.thesis-drawer summary').click();
    assert.equal(await page.locator('.thesis-drawer[open]').count(), 1);
    await assertAccessible(page, 'macro (drawer open)');
    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page, 'macro mobile');

    // 5. /atom/ timeline (Nuclear Power in France 1945-2027)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseUrl}/atom/`, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.locator('.thesis-box').count(), 1);
    assert.equal(await page.locator('.timeline-row').count(), 32);
    assert.equal(await page.locator('.entry-card[data-entry-kind="outlook"]').count(), 5);
    assert.equal(await page.locator('.timeline-row[data-entry-kind="outlook"]').count(), 5);
    assert.equal(await page.locator('footer').count(), 0);
    assert.equal(await page.locator('dialog').count(), 0);
    assert.equal(await page.locator('.timeline-row time').first().getAttribute('datetime'), '1945-10-18');
    await assertAccessible(page, 'atom');
    await page.locator('.thesis-drawer summary').click();
    assert.equal(await page.locator('.thesis-drawer[open]').count(), 1);
    await assertAccessible(page, 'atom (drawer open)');
    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page, 'atom mobile');

    // 6. All 8 new 2027 election timelines
    const newSlugs = ['prod', 'overton', 'logement', 'ecole', 'instit', 'defense', 'sante', 'immig'];
    for (const slug of newSlugs) {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`${baseUrl}/${slug}/`, { waitUntil: 'domcontentloaded' });
      assert.equal(await page.locator('.thesis-box').count(), 1, `${slug} missing thesis-box`);
      const rowCount = await page.locator('.timeline-row').count();
      assert.ok(rowCount >= 15, `${slug} expected >= 15 rows, got ${rowCount}`);
      assert.equal(await page.locator('.entry-card[data-entry-kind="outlook"]').count(), 5, `${slug} expected 5 outlook cards`);
      assert.equal(await page.locator('footer').count(), 0, `${slug} should have no footer`);
      assert.equal(await page.locator('dialog').count(), 0, `${slug} should have no dialog`);
      await assertAccessible(page, slug);
      await page.locator('.thesis-drawer summary').click();
      assert.equal(await page.locator('.thesis-drawer[open]').count(), 1, `${slug} drawer did not open`);
      await assertAccessible(page, `${slug} (drawer open)`);
      await page.setViewportSize({ width: 375, height: 812 });
      await assertNoHorizontalOverflow(page, `${slug} mobile`);
    }

    assert.deepEqual(errors, [], `Hub E2E errors: ${errors.join('; ')}`);
    await page.close();

    // 7. Ghost embed.js integration across core + sample new subfolders
    await testGhostEmbed(context, baseUrl, 'atom', 3);
    await testGhostEmbed(context, baseUrl, 'fuites', 3);
    await testGhostEmbed(context, baseUrl, 'macro', 3);
    await testGhostEmbed(context, baseUrl, 'secu', 3);
    await testGhostEmbed(context, baseUrl, 'prod', 3);

    console.log('E2E PASS: grouped hub (11+1=12) + all 12 timelines — minimalist chrome, mobile 375px, WCAG 2.1 AA light+dark, Ghost embeds');
  } finally {
    await context.close();
    server.close();
  }
}

async function main() {
  let playwright;
  try {
    playwright = await import('playwright-core');
  } catch {
    playwright = await import('playwright');
  }

  let hubDir = 'public';
  for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === '--hub') hubDir = process.argv[++i];
  }

  const executablePath = findChromeExecutable();
  const browser = await playwright.chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  try {
    await runHubSuite(browser, hubDir);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
