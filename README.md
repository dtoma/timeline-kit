# TimelineKit

A minimalist, source-backed investigative timeline engine—inspired by *Web3 is Going Just Great* and styled like an archival broadsheet newspaper.

Publish **all your timelines from one GitHub repository** (one folder per timeline under `timelines/<slug>/`), deployed to **GitHub Pages** for **\$0/month** on a single subdomain alongside Ghost (`https://timelines.dpmt.blog/`).

- **One repo, many timelines:**
  - `/` — Minimalist hub directory listing every timeline
  - `/fuites/` — *French Public-Sector Data Breaches & Cyberattacks* (19 entries, 2021–2027)
  - `/macro/` — *Macroeconomic Consensus* (40 entries: Consensus, Divergence & 2027 Outlook, 1873–2027)
  - `/secu/` — *History of the French Social Security System* (16 entries, 12 fiscal ledgers, 1944–2026)
- **Private authoring:** Edit CSVs directly in Git or maintain a **private Google Sheet** (Restricted access) with [`apps-script/publish.gs`](apps-script/publish.gs) (`@OnlyCurrentDoc`). Draft rows, draft citations, and your `inbox` tab stay private in Google Sheets.
- **Minimalist & accessible broadsheet UI (zero browser frameworks):**
  - Clean reading chrome (no search bars, tags, modals, or footers), light/dark toggle, and 0 `axe-core` WCAG 2.1 AA violations
  - Alternating desktop spine → single left spine on mobile (`375px`), Editorial Thesis card with a zero-JS `<details>` studies & methodology drawer
  - Inline metric callouts, optional **Money In / Money Out fiscal ledgers**, dual dates (event + disclosure), primary citations, and click-to-read **glossary popovers**
  - Auto-generated Open Graph permalinks (`/e/<id>/`), RSS 2.0 (`rss.xml`), JSON exports, and Ghost embeddable widget (`embed.js`)
- **Lean build toolchain:** 3 zero-transitive-dependency dev packages (`csv-parse`, `marked`, `zod`).

## Local Commands

```bash
npm ci                                            # Install build dependencies
npm run new-timeline -- my-slug --title "Title"   # Scaffold timelines/my-slug/ (add --ledgers for fiscal bars)
npm test                                          # Unit, Zod schema, scaffold & publish.gs tests
npm run build                                     # Build public/index.html + public/<slug>/
npm run verify                                    # Validate schema, zero draft leaks, links, OG & RSS
npm run test:e2e                                  # Playwright E2E + axe-core WCAG 2.1 AA (light & dark)
```

## Adding a New Timeline

### Option A — Local CLI scaffold
```bash
npm run new-timeline -- energy --title "French Energy Policy" --sort asc --accent "#1E3A5F"
# Edit timelines/energy/*.csv, then:
npm test && npm run build && npm run verify
git add timelines/energy && git commit -m "Add energy timeline" && git push
```

### Option B — Private Google Sheet (1-click publish)
1. Create a blank private Google Sheet (**Restricted**).
2. Open **Extensions → Apps Script**, paste [`apps-script/publish.gs`](apps-script/publish.gs), save, and reload the Sheet.
3. Click **Timeline → Initialize starter template (blank sheet)**.
4. Click **Timeline → Configure GitHub…** and set repo `dtoma/timeline-kit`, branch `main`, target folder `timelines/<slug>`, and a Fine-Grained PAT scoped to this repo (`Contents: Read and write`).
5. Click **Timeline → Publish timeline** to commit all 5 CSVs atomically and deploy to `https://timelines.dpmt.blog/<slug>/` in ~20 seconds.

## Embedding in Ghost
Add an **HTML Card** in Ghost:
```html
<div data-timeline-widget data-limit="5"></div>
<script async src="https://timelines.dpmt.blog/fuites/embed.js"></script>
```
Optional attributes: `data-limit="3"`, `data-theme="dark"`, `data-compact="1"`.

## CI/CD Workflows (`.github/workflows/`)

| Workflow | Trigger | Purpose |
| :--- | :--- | :--- |
| **[`ci.yml`](.github/workflows/ci.yml)** | Pull Requests & pushes | Unit tests, Zod schema & hub integrity, and Playwright E2E + `axe-core` WCAG 2.1 AA across desktop, mobile (`375px`), light/dark modes, and Ghost embeds. |
| **[`deploy.yml`](.github/workflows/deploy.yml)** | Push to `timelines/**`, `src/**`, `scripts/**`, `schema/**` | Builds & verifies hub + all subfolders (`--write-cname`) and deploys to GitHub Pages. |
| **[`link-check.yml`](.github/workflows/link-check.yml)** | Weekly (`cron`) & manual | Audits external citations with `lycheeverse/lychee-action` and opens/updates an issue if broken links appear. |
