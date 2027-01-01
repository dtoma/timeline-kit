#!/usr/bin/env node
/**
 * Headless Browser E2E Suite for TimelineKit Multi-Timeline Hub (Playwright + system Chrome).
 *
 * Verifies:
 *   - Root hub directory page (public/index.html) lists both timelines with zero errors & mobile OK
 *   - /fuites/: live sector filtering (54.4M -> 1.4M), URL sync, glossary popover, story thread, dark mode, mobile & Ghost embed
 *   - /secu/: chronological default sort (1944 first), live evolving metric (53% -> 90% on 1990 filter), 2 story threads, mobile & Ghost embed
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

    // 1. Root hub page
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.locator('.hub-card').count(), 2);
    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page, 'hub mobile');

    // 2. /fuites/ timeline (breaches)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseUrl}/fuites/`, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.locator('.timeline-row').count(), 6);
    assert.ok((await page.locator('[data-scoreboard-metric="records_exposed"]').textContent()).includes('54.4M'));

    await page.selectOption('[data-facet-select="sector"]', 'Healthcare & Hospitals');
    assert.equal(await page.locator('.timeline-row').count(), 2);
    assert.ok((await page.locator('[data-scoreboard-metric="records_exposed"]').textContent()).includes('1.4M'));
    assert.ok((await page.locator('[data-scoreboard-metric="cnil_fine_eur"]').textContent()).includes('0'));
    assert.ok(page.url().includes('sector='));

    await page.locator('.filter-chip').first().click();
    assert.equal(await page.locator('.timeline-row').count(), 6);

    await page.locator('.glossary-term').first().click();
    assert.equal(await page.locator('#info-popover').isVisible(), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#info-popover').isVisible(), false);

    await page.locator('[data-thread-pill="france-travail-2024"]').click();
    assert.equal(await page.locator('#thread-banner').isVisible(), true);
    assert.equal(await page.locator('.timeline-row').count(), 2);
    assert.equal(await page.locator('.timeline-row time').first().getAttribute('datetime'), '2024-03-08');

    await page.locator('#theme-toggle').click();
    assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark');

    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page, 'fuites mobile');

    await page.goto(`${baseUrl}/fuites/e/2026-01-france-travail-cnil-fine/`, { waitUntil: 'domcontentloaded' });
    await assertNoHorizontalOverflow(page, 'fuites permalink mobile');
    await page.locator('.glossary-term').first().click();
    assert.equal(await page.locator('#info-popover').isVisible(), true);

    // 3. /secu/ timeline (French Social Security 1944-2026)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseUrl}/secu/`, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.locator('.timeline-row').count(), 10);
    assert.ok((await page.locator('#sort-toggle').textContent()).includes('Chronological'));
    assert.equal(await page.locator('.timeline-row time').first().getAttribute('datetime'), '1944-03-15');

    // Evolving percent/latest indicator: 53% unfiltered -> 90% when filtered to 1990
    assert.equal((await page.locator('[data-scoreboard-metric="cotisations_pct"]').textContent()).trim(), '53%');
    await page.selectOption('#filter-year', '1990');
    assert.equal(await page.locator('.timeline-row').count(), 1);
    assert.equal((await page.locator('[data-scoreboard-metric="cotisations_pct"]').textContent()).trim(), '90%');

    await page.locator('.filter-chip').first().click();
    assert.equal(await page.locator('[data-thread-pill]').count(), 2);
    await page.locator('[data-thread-pill="governance-shift"]').click();
    assert.equal(await page.locator('.timeline-row').count(), 5);

    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page, 'secu mobile');

    assert.deepEqual(errors, [], `Hub E2E errors: ${errors.join('; ')}`);
    await page.close();

    // 4. Ghost embed.js integration on both subfolders
    await testGhostEmbed(context, baseUrl, 'fuites', 3);
    await testGhostEmbed(context, baseUrl, 'secu', 3);

    console.log('E2E PASS: hub + /fuites/ + /secu/ (desktop, mobile, live 53%->90%, threads, glossary, dark mode, Ghost embeds)');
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
