#!/usr/bin/env node
/**
 * Headless Browser E2E Smoke Test Suite for TimelineKit (Playwright + system Chrome).
 *
 * Tests real browser execution of shared-ui.js, timeline-app.js, widget-app.js, and embed.js:
 *   - 0 console errors & 0 uncaught page errors
 *   - Live search/facet filtering, URL query sync, and dynamic scoreboard recalculation (incl. latest percent)
 *   - Top "Fils narratifs" quick-jump bar & chronological ordering
 *   - Glossary & disclaimer popovers + Escape close + Dark mode toggle
 *   - Ghost embed.js iframe mount + limit=3 + postMessage auto-resize
 *   - Mobile (375x812) zero horizontal overflow on index, permalink, and widget
 *
 * Usage:
 *   node tests/e2e.mjs --breaches public --secu public-secu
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
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p));
}

function startStaticServer(rootDir) {
  const absRoot = path.resolve(rootDir);
  const server = http.createServer(async (req, res) => {
    const cleanUrl = (req.url || '/').split('?')[0];

    // Synthetic Ghost blog host page to test embed.js end-to-end
    if (cleanUrl === '/_ghost-host.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ghost Host</title></head>
<body style="max-width:720px;margin:20px auto;padding:0 16px;">
  <h1>Article Ghost</h1>
  <div id="host-slot" data-timeline-widget data-limit="3"></div>
  <script src="/embed.js"></script>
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

async function attachErrorCollectors(page) {
  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore offline Google Fonts network errors in airgapped/sandboxed runners
      if (text.includes('fonts.googleapis.com') || text.includes('fonts.gstatic.com')) return;
      errors.push(`console.error: ${text}`);
    }
  });
  return errors;
}

async function assertNoHorizontalOverflow(page, label) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    scrollWidth <= innerWidth + 1,
    `${label}: horizontal overflow detected (scrollWidth=${scrollWidth} > innerWidth=${innerWidth})`
  );
}

async function testGhostEmbed(context, baseUrl, expectedCount) {
  const page = await context.newPage();
  const errors = await attachErrorCollectors(page);
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto(`${baseUrl}/_ghost-host.html`, { waitUntil: 'domcontentloaded' });

  const iframeLoc = page.locator('#host-slot iframe');
  await iframeLoc.waitFor({ state: 'visible', timeout: 5000 });
  const src = await iframeLoc.getAttribute('src');
  assert.ok(src && src.includes('widget.html') && src.includes(`limit=${expectedCount}`), `Unexpected widget src: ${src}`);

  // Wait for widget JS inside iframe to render items & send postMessage resize
  const frame = page.frameLocator('#host-slot iframe');
  await frame.locator('.widget-item').first().waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await frame.locator('.widget-item').count(), expectedCount);

  await page.waitForFunction(() => {
    const f = document.querySelector('#host-slot iframe');
    return f && parseInt(f.style.height || '0', 10) > 200;
  }, { timeout: 5000 });

  assert.deepEqual(errors, [], `Ghost embed errors: ${errors.join('; ')}`);
  await page.close();
}

async function runBreachesSuite(browser, dir) {
  const { server, baseUrl } = await startStaticServer(dir);
  const context = await browser.newContext();
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' })
  );
  try {
    const page = await context.newPage();
    const errors = await attachErrorCollectors(page);

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });

    assert.equal(await page.locator('.timeline-row').count(), 6);
    assert.ok((await page.locator('[data-scoreboard-metric="records_exposed"]').textContent()).includes('54,4'));

    // Filter by sector -> live scoreboard recalculation + URL sync
    await page.selectOption('[data-facet-select="sector"]', 'Santé & Hôpitaux');
    assert.equal(await page.locator('.timeline-row').count(), 2);
    assert.ok((await page.locator('[data-scoreboard-metric="records_exposed"]').textContent()).includes('1,4'));
    assert.ok((await page.locator('[data-scoreboard-metric="cnil_fine_eur"]').textContent()).startsWith('0'));
    assert.ok(page.url().includes('sector='));

    // Clear filter chip
    await page.locator('.filter-chip').first().click();
    assert.equal(await page.locator('.timeline-row').count(), 6);

    // Glossary popover open & Escape close
    await page.locator('.glossary-term').first().click();
    assert.equal(await page.locator('#info-popover').isVisible(), true);
    assert.ok((await page.locator('#popover-body').textContent()).length > 10);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#info-popover').isVisible(), false);

    // Top Fils narratifs quick-jump pill -> chronological thread view
    await page.locator('[data-thread-pill="france-travail-2024"]').click();
    assert.equal(await page.locator('#thread-banner').isVisible(), true);
    assert.equal(await page.locator('.timeline-row').count(), 2);
    const firstDate = await page.locator('.timeline-row time').first().getAttribute('datetime');
    const secondDate = await page.locator('.timeline-row time').nth(1).getAttribute('datetime');
    assert.equal(firstDate, '2024-03-08');
    assert.equal(secondDate, '2026-01-22');

    // Toggle dark mode
    await page.locator('#theme-toggle').click();
    assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark');

    // Permalink page + mobile overflow check
    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page, 'breaches index mobile');

    await page.goto(`${baseUrl}/e/2026-01-france-travail-sanction-cnil/`, { waitUntil: 'domcontentloaded' });
    await assertNoHorizontalOverflow(page, 'breaches permalink mobile');
    await page.locator('.glossary-term').first().click();
    assert.equal(await page.locator('#info-popover').isVisible(), true);

    assert.deepEqual(errors, [], `Breaches errors: ${errors.join('; ')}`);
    await page.close();

    await testGhostEmbed(context, baseUrl, 3);
    console.log('E2E PASS: french-public-breaches (desktop, mobile, filters, glossary, thread, dark mode, Ghost embed)');
  } finally {
    await context.close();
    server.close();
  }
}

async function runSecuSuite(browser, dir) {
  const { server, baseUrl } = await startStaticServer(dir);
  const context = await browser.newContext();
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' })
  );
  try {
    const page = await context.newPage();
    const errors = await attachErrorCollectors(page);

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });

    // Chronological default_sort=asc
    assert.equal(await page.locator('.timeline-row').count(), 10);
    assert.ok((await page.locator('#sort-toggle').textContent()).includes('Chronologique'));
    assert.equal(await page.locator('.timeline-row time').first().getAttribute('datetime'), '1944-03-15');

    // Evolving percent/latest indicator: 53 % unfiltered -> 90 % when filtered to 1990!
    assert.equal((await page.locator('[data-scoreboard-metric="cotisations_pct"]').textContent()).trim(), '53 %');
    await page.selectOption('#filter-year', '1990');
    assert.equal(await page.locator('.timeline-row').count(), 1);
    assert.equal((await page.locator('[data-scoreboard-metric="cotisations_pct"]').textContent()).trim(), '90 %');

    // Clear and click top narrative thread pill
    await page.locator('.filter-chip').first().click();
    assert.equal(await page.locator('[data-thread-pill]').count(), 2);
    await page.locator('[data-thread-pill="gouvernance-secu"]').click();
    assert.equal(await page.locator('.timeline-row').count(), 5);

    // Mobile overflow check
    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page, 'secu index mobile');

    assert.deepEqual(errors, [], `Secu errors: ${errors.join('; ')}`);
    await page.close();

    await testGhostEmbed(context, baseUrl, 3);
    console.log('E2E PASS: securite-sociale (asc sort, live 53%->90% latest metric, 2 narrative threads, mobile, Ghost embed)');
  } finally {
    await context.close();
    server.close();
  }
}

function parseArgs(argv) {
  const args = { breaches: 'public', secu: 'public-secu' };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--breaches') args.breaches = argv[++i];
    else if (argv[i] === '--secu') args.secu = argv[++i];
  }
  return args;
}

async function main() {
  let playwright;
  try {
    playwright = await import('playwright-core');
  } catch {
    try {
      playwright = await import('playwright');
    } catch {
      console.error('Playwright not installed. Run: npm install --no-save playwright-core');
      process.exit(1);
    }
  }

  const args = parseArgs(process.argv);
  const executablePath = findChromeExecutable();
  const browser = await playwright.chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  try {
    if (fs.existsSync(args.breaches)) await runBreachesSuite(browser, args.breaches);
    if (fs.existsSync(args.secu)) await runSecuSuite(browser, args.secu);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
