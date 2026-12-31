# TimelineKit

A zero-dependency, reusable investigative timeline publishing engine—inspired by *Web3 is Going Just Great* and styled like an investigative broadsheet newspaper.

- **\$0 hosting:** Static HTML/CSS/JS deployed to **GitHub Pages** on your own subdomain (e.g. `fuites.yourdomain.fr` alongside your Ghost blog).
- **100% private authoring:** Author in a **private Google Sheet** (restricted access) using `@OnlyCurrentDoc` Apps Script ([`apps-script/publish.gs`](apps-script/publish.gs)). Unpublished `draft` rows, draft sources, and your `inbox` tab never leave your Sheet.
- **Investigative features built-in (config-driven, reusable for any topic):**
  - Dynamic **scoreboard counters** (`count`, `sum`, `max`, and evolving `latest` + `percent` indicators) that recalculate live as readers filter
  - Multi-facet filtering, instant search (`/`), sort toggle, and shareable URL query params
  - Top **Fils narratifs** quick-jump bar & linked chronological story threads ("Dossiers")
  - Dual dates (incident date + disclosure date) & auto-linked **glossary popovers**
  - Per-entry **Open Graph permalink pages** (`/e/<id>/`), **RSS 2.0** (`rss.xml`), and **JSON open-data exports**
  - Auto-resizing **Ghost embeddable widget** (`widget.html` + `embed.js`)

## Local Commands (Zero Runtime Dependencies)

```bash
npm test              # Unit, schema, glossary/XSS & publish.gs sandbox tests
npm run build:sample  # Compile & build french-public-breaches -> public/
npm run verify:sample # Validate JSON Schema, zero draft leaks, internal links & RSS
npm run build:secu    # Compile & build securite-sociale -> public-secu/
npm run verify:secu   # Validate second timeline
npm run test:e2e      # Headless Chrome Playwright E2E (desktop + mobile + Ghost embed)
npm run check:links   # Check external citations & query Wayback Machine snapshots
```

## CI/CD Workflows (`.github/workflows/`)

| Workflow | Trigger | Purpose |
| :--- | :--- | :--- |
| **[`ci.yml`](.github/workflows/ci.yml)** | Pull Requests & engine pushes | Runs `npm test`, builds & verifies both templates, checks `generate-xlsx-template.py`, and runs headless Chrome Playwright E2E (`tests/e2e.mjs`) across desktop, mobile (`375px`), and a live Ghost `embed.js` host page. |
| **[`deploy.yml`](.github/workflows/deploy.yml)** | Push to `data/**` or manual | Fast publish (~25s): runs `npm test` → compile → build with `--write-cname` → `verify-site.mjs` → GitHub Pages. |
| **[`reusable-deploy.yml`](.github/workflows/reusable-deploy.yml)** | `workflow_call` | Shared engine deployment for separate per-subdomain content repos (`dtoma/fuites-public`, `dtoma/histoire-secu`, etc.). |
| **[`link-check.yml`](.github/workflows/link-check.yml)** | Weekly (`cron`) & manual | Audits external `sources.csv` links, separates bot-protected `403`/`429` from true `404`/`410` rot, suggests Wayback snapshots, and opens/updates a single GitHub Issue only when broken links exist. |

## Publishing Multiple Timelines (One Subdomain Each)

Keep **`timeline-kit`** as your shared engine repository, and create one ultra-tiny content repo per timeline subdomain:
1. Create a content repo containing only `data/{config,fields,entries,sources,glossary}.csv` and copy [`templates/content-repo-deploy.yml`](templates/content-repo-deploy.yml) into `.github/workflows/deploy.yml`.
2. Enable **Settings → Pages → Source: GitHub Actions**.
3. Create a blank **private** Google Sheet → *Extensions → Apps Script* → paste [`apps-script/publish.gs`](apps-script/publish.gs) → **Chronologie → Initialiser le modèle (feuille vierge)**.
4. Set `site_url` in `config` (e.g. `https://fuites.yourdomain.fr`) and add a `CNAME` DNS record (`fuites` → `<your-github-username>.github.io`).
5. Configure **Chronologie → Configurer GitHub…** with a Fine-Grained PAT scoped to *that single content repo* (`Contents: Read and write`), then click **Chronologie → Publier la chronologie**.

## Embedding in Ghost
Add an **HTML Card** in any Ghost post or page:
```html
<div data-timeline-widget data-limit="5"></div>
<script async src="https://fuites.yourdomain.fr/embed.js"></script>
```
Optional attributes: `data-limit="3"`, `data-theme="dark"`, `data-compact="1"`.
