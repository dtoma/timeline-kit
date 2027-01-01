# TimelineKit

A zero-dependency, reusable investigative timeline publishing engine—inspired by *Web3 is Going Just Great* and styled like an investigative broadsheet newspaper.

Publish **all your timelines from a single GitHub repository** (one subfolder per timeline under `timelines/<slug>/`), deployed to **GitHub Pages** for **\$0/month** on a single subdomain alongside your Ghost blog.

- **One repo, many timelines:**
  - `/` — Auto-generated hub directory listing every timeline with live scoreboard metrics
  - `/fuites/` — *French Public-Sector Data Breaches & Cyberattacks*
  - `/secu/` — *History of the French Social Security System (1944–2026)*
- **100% private authoring:** Edit each timeline in its own **private Google Sheet** (Restricted access) using [`apps-script/publish.gs`](apps-script/publish.gs) (`@OnlyCurrentDoc`). Unpublished `draft` rows, draft citations, and your `inbox` tab never leave Google Sheets.
- **Built-in investigative features (100% config-driven):**
  - Dynamic **scoreboard counters** (`count`, `sum`, `max`, and evolving `latest` + `percent` indicators) that recalculate live as readers filter
  - Instant search (`/`), multi-facet/year/actor filtering synced to shareable URL params, and chronological/reverse sort toggle
  - Top **Story threads** quick-jump bar & chronological dossier mode
  - Dual dates (event date + disclosure date) & auto-linked **glossary popovers**
  - Per-entry **Open Graph permalink pages** (`/e/<id>/`), **RSS 2.0** (`rss.xml`), and **JSON open-data exports**
  - Auto-resizing **Ghost embeddable widget** (`widget.html` + `embed.js`)

## Local Commands (Zero Runtime Dependencies)

```bash
npm test         # Unit, schema, glossary/XSS & publish.gs sandbox tests
npm run build    # Build public/index.html (hub) + public/<slug>/ for every timeline
npm run verify   # Validate JSON Schema, zero draft leaks, internal links, OG tags & RSS
npm run test:e2e # Headless Chrome Playwright E2E (hub + desktop + mobile + Ghost embeds)
npm run check:links # Audit external citations across all timelines/*/sources.csv
```

## Adding a New Timeline
1. Create a folder `timelines/<slug>/` with 5 CSV tabs (`config.csv`, `fields.csv`, `entries.csv`, `sources.csv`, `glossary.csv`), **or** create a blank private Google Sheet, paste [`apps-script/publish.gs`](apps-script/publish.gs), run **Timeline → Initialize starter template**, and configure target folder `timelines/<slug>` in **Timeline → Configure GitHub…**.
2. Push (or click **Timeline → Publish timeline** in Google Sheets): GitHub Actions validates, builds, and deploys `https://dtoma.github.io/timeline-kit/<slug>/` (or `https://timelines.yourdomain.com/<slug>/`) in ~20 seconds.

## Using One Custom Subdomain Alongside Ghost
1. At your DNS provider, add **one** `CNAME` record: `timelines` → `dtoma.github.io`.
2. Update `"siteUrl"` in [`timelines/site.json`](timelines/site.json) to `"https://timelines.yourdomain.com"` and push. `deploy.yml` writes `public/CNAME` automatically, and every timeline (`/<slug>/`) inherits the custom domain.
3. Embed any timeline in a Ghost **HTML Card**:
```html
<div data-timeline-widget data-limit="5"></div>
<script async src="https://timelines.yourdomain.com/fuites/embed.js"></script>
```
Optional attributes: `data-limit="3"`, `data-theme="dark"`, `data-compact="1"`.

## CI/CD Workflows (`.github/workflows/`)

| Workflow | Trigger | Purpose |
| :--- | :--- | :--- |
| **[`ci.yml`](.github/workflows/ci.yml)** | Pull Requests & pushes | Unit tests, schema & hub link integrity, Python `.xlsx` check, and headless Chrome Playwright E2E across hub, desktop, mobile (`375px`), and Ghost `embed.js` iframes. |
| **[`deploy.yml`](.github/workflows/deploy.yml)** | Push to `timelines/**`, `src/**`, `scripts/**` | Fast publish (~20s): `npm test` → `build-all.mjs --write-cname` → `verify-site.mjs --hub public` → GitHub Pages. |
| **[`link-check.yml`](.github/workflows/link-check.yml)** | Weekly (`cron`) & manual | Audits external citations across all `timelines/*/sources.csv`, separates bot-protected `403`/`429` from broken `404`/`410`, suggests Wayback snapshots, and opens/updates a GitHub Issue only when broken links exist. |
