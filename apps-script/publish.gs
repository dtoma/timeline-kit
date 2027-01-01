/**
 * @OnlyCurrentDoc
 *
 * Google Apps Script — 1-click private publish to GitHub (no public sheet sharing needed).
 *
 * Privacy & least-privilege design:
 *   - @OnlyCurrentDoc restricts Google Apps Script authorization strictly to THIS spreadsheet.
 *   - Keep your Google Sheet "Restricted" (private).
 *   - Draft/archived rows, their citations, and the private "inbox" tab NEVER leave Google Sheets.
 *   - Commits all 5 published CSVs in ONE atomic Git commit (GitHub Git Data API) using a
 *     Fine-Grained PAT scoped strictly to one repo ("Contents: Read and write").
 *   - Supports multiple timelines in one repo by targeting a subfolder (e.g. "timelines/fuites").
 *
 * Setup:
 *   1. Create a blank private Google Sheet.
 *   2. Extensions -> Apps Script -> paste this file into Code.gs and save.
 *   3. Reload the Sheet: a "Timeline" menu appears in the top bar.
 *   4. (Optional on blank sheet) Timeline -> Initialize starter template
 *   5. Timeline -> Configure GitHub... then Timeline -> Publish timeline
 */

const PROP_REPO = 'TIMELINE_GH_REPO';         // e.g. dtoma/timeline-kit
const PROP_BRANCH = 'TIMELINE_GH_BRANCH';     // default: main
const PROP_DATA_DIR = 'TIMELINE_GH_DATA_DIR'; // e.g. timelines/fuites
const PROP_TOKEN = 'TIMELINE_GH_TOKEN';       // Fine-grained PAT (Contents: Read & write on 1 repo)

const PUBLISHED_TABS = ['config', 'fields', 'entries', 'sources', 'glossary'];
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_RE = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/;

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Timeline')
    .addItem('Publish timeline', 'publishTimeline')
    .addItem('Validate sheet data', 'validateSheetData')
    .addSeparator()
    .addItem('Configure GitHub…', 'configureGitHub')
    .addItem('Clear GitHub config', 'clearGitHubConfig')
    .addSeparator()
    .addItem('Initialize starter template (blank sheet)', 'bootstrapTemplate')
    .addToUi();
}

function configureGitHub() {
  const ui = SpreadsheetApp.getUi();
  const props = PropertiesService.getDocumentProperties();

  const currentRepo = props.getProperty(PROP_REPO) || 'dtoma/timeline-kit';
  const currentBranch = props.getProperty(PROP_BRANCH) || 'main';
  const currentDir = props.getProperty(PROP_DATA_DIR) || 'timelines/fuites';

  const repoRes = ui.prompt(
    'GitHub Configuration (1/4)',
    `Target repository (owner/repo) [default: ${currentRepo}]:`,
    ui.ButtonSet.OK_CANCEL
  );
  if (repoRes.getSelectedButton() !== ui.Button.OK) return;
  const repo = repoRes.getResponseText().trim() || currentRepo;
  if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) {
    ui.alert('Invalid repository format. Use "owner/repo" (e.g. dtoma/timeline-kit).');
    return;
  }

  const branchRes = ui.prompt(
    'GitHub Configuration (2/4)',
    `Target branch [default: ${currentBranch}]:`,
    ui.ButtonSet.OK_CANCEL
  );
  if (branchRes.getSelectedButton() !== ui.Button.OK) return;
  const branch = branchRes.getResponseText().trim() || currentBranch;

  const dirRes = ui.prompt(
    'GitHub Configuration (3/4)',
    `Target folder inside repository (e.g. timelines/fuites) [default: ${currentDir}]:`,
    ui.ButtonSet.OK_CANCEL
  );
  if (dirRes.getSelectedButton() !== ui.Button.OK) return;
  const dataDir = (dirRes.getResponseText().trim() || currentDir).replace(/^\/+|\/+$/g, '');

  const tokenRes = ui.prompt(
    'GitHub Configuration (4/4)',
    'Fine-grained PAT (scoped to THIS repo only, "Contents: Read and write").\nLeave blank to keep existing token:',
    ui.ButtonSet.OK_CANCEL
  );
  if (tokenRes.getSelectedButton() !== ui.Button.OK) return;
  const token = tokenRes.getResponseText().trim() || props.getProperty(PROP_TOKEN) || '';
  if (!token) {
    ui.alert('A GitHub Fine-grained PAT is required.');
    return;
  }

  props.setProperties({
    [PROP_REPO]: repo,
    [PROP_BRANCH]: branch,
    [PROP_DATA_DIR]: dataDir,
    [PROP_TOKEN]: token,
  });

  ui.alert(
    'Configuration saved',
    `Target: ${repo} (${branch}:${dataDir}/).\nYour Google Sheet can stay 100% private.`,
    ui.ButtonSet.OK
  );
}

function clearGitHubConfig() {
  const ui = SpreadsheetApp.getUi();
  const res = ui.alert(
    'Clear GitHub config',
    'Remove the GitHub repository and token saved in this sheet?',
    ui.ButtonSet.YES_NO
  );
  if (res !== ui.Button.YES) return;

  PropertiesService.getDocumentProperties().deleteAllProperties();
  ui.alert('GitHub configuration cleared.');
}

function formatCellValue_(val, timeZone) {
  if (val === null || val === undefined) return '';
  if (Object.prototype.toString.call(val) === '[object Date]') {
    return Utilities.formatDate(val, timeZone, 'yyyy-MM-dd');
  }
  if (typeof val === 'boolean') {
    return val ? 'true' : 'false';
  }
  return String(val);
}

function escapeCsvCell_(val) {
  const s = String(val);
  if (/[",\r\n]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function matrixToCsv_(rows) {
  return rows.map((r) => r.map(escapeCsvCell_).join(',')).join('\n') + '\n';
}

function readNormalizedTab_(sheet, timeZone) {
  const raw = sheet.getDataRange().getValues();
  if (!raw || raw.length === 0) return { headers: [], rows: [] };
  const headers = raw[0].map((h) => String(h || '').trim());
  const rows = [];
  for (let i = 1; i < raw.length; i++) {
    const formatted = raw[i].map((cell) => formatCellValue_(cell, timeZone).trim());
    if (formatted.some((c) => c !== '')) {
      rows.push({ rowNum: i + 1, cells: formatted });
    }
  }
  return { headers, rows };
}

function buildPublishedExport_(ss) {
  const timeZone = ss.getSpreadsheetTimeZone();
  const errors = [];
  const warnings = [];
  const tabs = {};

  for (let i = 0; i < PUBLISHED_TABS.length; i++) {
    const name = PUBLISHED_TABS[i];
    const sheet = ss.getSheetByName(name);
    if (!sheet) {
      errors.push(`Missing required tab: "${name}".`);
    } else {
      tabs[name] = readNormalizedTab_(sheet, timeZone);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors, warnings, files: {}, stats: {} };
  }

  const cfgKeyIdx = tabs.config.headers.indexOf('key');
  const cfgValIdx = tabs.config.headers.indexOf('value');
  let hasTitle = false;
  if (cfgKeyIdx < 0 || cfgValIdx < 0) {
    errors.push('config: columns "key" and "value" are required.');
  } else {
    tabs.config.rows.forEach((r) => {
      if (r.cells[cfgKeyIdx] === 'title' && r.cells[cfgValIdx]) hasTitle = true;
    });
    if (!hasTitle) errors.push('config: required key "title" is missing or blank.');
  }

  const eH = tabs.entries.headers;
  const eCol = (k) => eH.indexOf(k);
  ['id', 'status', 'date', 'title', 'summary_md'].forEach((req) => {
    if (eCol(req) < 0) errors.push(`entries: required column "${req}" is missing.`);
  });

  const seenIds = {};
  const publishedIds = {};
  const publishedEntryRows = [eH];
  let draftCount = 0;

  if (errors.length === 0) {
    tabs.entries.rows.forEach((r) => {
      const id = r.cells[eCol('id')] || '';
      const status = (r.cells[eCol('status')] || 'draft').toLowerCase();
      const dateStr = r.cells[eCol('date')] || '';
      const disclosedStr = eCol('disclosed_date') >= 0 ? r.cells[eCol('disclosed_date')] || '' : '';
      const title = r.cells[eCol('title')] || '';
      const summary = r.cells[eCol('summary_md')] || '';

      if (!SLUG_RE.test(id)) {
        errors.push(`entries row ${r.rowNum}: invalid slug id "${id}" (lowercase letters, digits, hyphens only).`);
        return;
      }
      if (seenIds[id]) {
        errors.push(`entries row ${r.rowNum}: duplicate id "${id}".`);
        return;
      }
      seenIds[id] = true;

      if (status !== 'published') {
        draftCount++;
        return; // Remains strictly private in Google Sheets
      }

      if (!DATE_RE.test(dateStr)) {
        errors.push(`entries row ${r.rowNum} (${id}): invalid date "${dateStr}" (use YYYY-MM-DD, YYYY-MM, or YYYY).`);
      }
      if (disclosedStr && !DATE_RE.test(disclosedStr)) {
        errors.push(`entries row ${r.rowNum} (${id}): invalid disclosed_date "${disclosedStr}".`);
      }
      if (!title) errors.push(`entries row ${r.rowNum} (${id}): missing title.`);
      if (!summary) errors.push(`entries row ${r.rowNum} (${id}): missing summary_md.`);

      publishedIds[id] = true;
      publishedEntryRows.push(r.cells);
    });
  }

  const sH = tabs.sources.headers;
  const sEntryIdx = sH.indexOf('entry_id');
  const sUrlIdx = sH.indexOf('url');
  const publishedSourceRows = [sH];
  const citedPublishedIds = {};
  let skippedDraftSources = 0;

  if (sEntryIdx < 0 || sUrlIdx < 0) {
    errors.push('sources: columns "entry_id" and "url" are required.');
  } else {
    tabs.sources.rows.forEach((r) => {
      const eid = r.cells[sEntryIdx] || '';
      const url = r.cells[sUrlIdx] || '';

      if (!seenIds[eid]) {
        warnings.push(`sources row ${r.rowNum}: entry_id "${eid}" not found in entries (skipped).`);
        return;
      }
      if (!publishedIds[eid]) {
        skippedDraftSources++;
        return; // Citation for a draft entry stays private
      }
      if (!/^https?:\/\//i.test(url)) {
        errors.push(`sources row ${r.rowNum} (${eid}): invalid URL "${url}".`);
        return;
      }
      citedPublishedIds[eid] = true;
      publishedSourceRows.push(r.cells);
    });
  }

  Object.keys(publishedIds).forEach((id) => {
    if (!citedPublishedIds[id]) {
      warnings.push(`entries (${id}): no linked citations in the "sources" tab.`);
    }
  });

  const files = {
    'config.csv': matrixToCsv_([tabs.config.headers].concat(tabs.config.rows.map((r) => r.cells))),
    'fields.csv': matrixToCsv_([tabs.fields.headers].concat(tabs.fields.rows.map((r) => r.cells))),
    'entries.csv': matrixToCsv_(publishedEntryRows),
    'sources.csv': matrixToCsv_(publishedSourceRows),
    'glossary.csv': matrixToCsv_([tabs.glossary.headers].concat(tabs.glossary.rows.map((r) => r.cells))),
  };

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    files,
    stats: {
      publishedEntries: Object.keys(publishedIds).length,
      excludedDrafts: draftCount,
      publishedSources: publishedSourceRows.length - 1,
      excludedDraftSources: skippedDraftSources,
      glossaryTerms: tabs.glossary.rows.length,
    },
  };
}

function validateSheetData(silent) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ui = SpreadsheetApp.getUi();
  const result = buildPublishedExport_(ss);

  if (!silent || !result.ok) {
    const lines = [];
    if (result.ok) {
      lines.push(
        `OK — ${result.stats.publishedEntries} published entry(ies), ` +
          `${result.stats.publishedSources} source(s), ` +
          `${result.stats.glossaryTerms} glossary term(s).`
      );
      if (result.stats.excludedDrafts > 0) {
        lines.push(
          `Private — ${result.stats.excludedDrafts} draft(s) and ` +
            `${result.stats.excludedDraftSources} linked source(s) will remain private in this sheet.`
        );
      }
    } else {
      lines.push(`ERRORS (${result.errors.length}):\n• ` + result.errors.join('\n• '));
    }
    if (result.warnings.length > 0) {
      lines.push(`\nWARNINGS (${result.warnings.length}):\n• ` + result.warnings.join('\n• '));
    }
    ui.alert('Timeline validation', lines.join('\n'), ui.ButtonSet.OK);
  }

  return result;
}

function ghRequest_(method, apiPath, token, payload) {
  const opts = {
    method: method,
    contentType: 'application/json',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    muteHttpExceptions: true,
  };
  if (payload !== undefined) {
    opts.payload = JSON.stringify(payload);
  }
  const res = UrlFetchApp.fetch(`https://api.github.com${apiPath}`, opts);
  const code = res.getResponseCode();
  const text = res.getContentText();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch (e) {}
  if (code < 200 || code >= 300) {
    const msg = (json && json.message) || text || `HTTP ${code}`;
    throw new Error(`GitHub API (${method} ${apiPath}) -> HTTP ${code}: ${msg}`);
  }
  return json;
}

function encodeBase64Utf8_(text) {
  return Utilities.base64Encode(Utilities.newBlob(text, 'text/csv; charset=utf-8').getBytes());
}

function commitFilesAtomically_(repo, branch, dataDir, filesMap, token, commitMessage) {
  const ref = ghRequest_('get', `/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`, token);
  const baseCommitSha = ref.object.sha;
  const baseCommit = ghRequest_('get', `/repos/${repo}/git/commits/${baseCommitSha}`, token);
  const baseTreeSha = baseCommit.tree.sha;

  const treeEntries = Object.keys(filesMap).map((filename) => {
    const blob = ghRequest_('post', `/repos/${repo}/git/blobs`, token, {
      content: encodeBase64Utf8_(filesMap[filename]),
      encoding: 'base64',
    });
    const repoPath = dataDir ? `${dataDir}/${filename}` : filename;
    return { path: repoPath, mode: '100644', type: 'blob', sha: blob.sha };
  });

  const newTree = ghRequest_('post', `/repos/${repo}/git/trees`, token, {
    base_tree: baseTreeSha,
    tree: treeEntries,
  });

  if (newTree.sha === baseTreeSha) {
    return { changed: false, sha: baseCommitSha };
  }

  const newCommit = ghRequest_('post', `/repos/${repo}/git/commits`, token, {
    message: commitMessage,
    tree: newTree.sha,
    parents: [baseCommitSha],
  });

  ghRequest_('patch', `/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, token, {
    sha: newCommit.sha,
    force: false,
  });

  return { changed: true, sha: newCommit.sha };
}

function publishTimeline() {
  const ui = SpreadsheetApp.getUi();
  const props = PropertiesService.getDocumentProperties();

  const repo = props.getProperty(PROP_REPO);
  const branch = props.getProperty(PROP_BRANCH) || 'main';
  const dataDir = props.getProperty(PROP_DATA_DIR) || 'timelines/fuites';
  const token = props.getProperty(PROP_TOKEN);

  if (!repo || !token) {
    ui.alert('Please configure GitHub first via Timeline → Configure GitHub…');
    return;
  }

  const check = validateSheetData(true);
  if (!check.ok) return;

  const isoNow = Utilities.formatDate(new Date(), 'UTC', "yyyy-MM-dd'T'HH:mm:ss'Z'");
  const commitMsg =
    `chore(${dataDir}): publish ${check.stats.publishedEntries} entries ` +
    `(${check.stats.publishedSources} sources) — ${isoNow}`;

  try {
    const res = commitFilesAtomically_(repo, branch, dataDir, check.files, token, commitMsg);
    if (!res.changed) {
      ui.alert('No changes to publish', 'Published data already matches GitHub.', ui.ButtonSet.OK);
      return;
    }

    const shortSha = res.sha.slice(0, 7);
    const lines = [
      `Commit ${shortSha} pushed to ${repo} (${branch}:${dataDir}/).`,
      `• ${check.stats.publishedEntries} published entry(ies), ${check.stats.publishedSources} source(s).`,
      `• ${check.stats.excludedDrafts} draft(s) kept private in this sheet.`,
      `\nGitHub Actions will rebuild and deploy your site in ~20 seconds.`,
    ];
    if (check.warnings.length > 0) {
      lines.push(`\nWarnings (${check.warnings.length}):\n• ` + check.warnings.join('\n• '));
    }
    ui.alert('Publish started!', lines.join('\n'), ui.ButtonSet.OK);
  } catch (err) {
    ui.alert('Publish failed', String(err.message || err), ui.ButtonSet.OK);
  }
}

function bootstrapTemplate() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const existing = PUBLISHED_TABS.concat(['inbox']).filter((name) => ss.getSheetByName(name));
  if (existing.length > 0) {
    ui.alert(
      'Tabs already exist',
      `Found existing tabs: ${existing.join(', ')}.\nRun this on a blank spreadsheet to avoid overwriting data.`,
      ui.ButtonSet.OK
    );
    return;
  }

  const confirm = ui.alert(
    'Initialize starter template',
    'Create all 6 tabs (entries, sources, fields, glossary, config, inbox) with dropdown validations and sample English data?',
    ui.ButtonSet.YES_NO
  );
  if (confirm !== ui.Button.YES) return;

  const initialSheets = ss.getSheets();
  const templates = getStarterTemplateData_();
  const order = ['entries', 'sources', 'fields', 'glossary', 'config', 'inbox'];

  order.forEach((tabName) => {
    const def = templates[tabName];
    const ws = ss.insertSheet(tabName);
    const numRows = def.rows.length;
    const numCols = def.rows[0].length;

    if (def.textCols) {
      def.textCols.forEach((colIdx) => ws.getRange(2, colIdx, 500, 1).setNumberFormat('@'));
    }

    ws.getRange(1, 1, numRows, numCols).setValues(def.rows);
    ws.setFrozenRows(1);

    ws.getRange(1, 1, 1, numCols)
      .setBackground('#1C1917')
      .setFontColor('#FAF9F6')
      .setFontWeight('bold')
      .setVerticalAlignment('middle');
    ws.setRowHeight(1, 28);

    if (numRows > 1) ws.getRange(2, 1, numRows - 1, numCols).setVerticalAlignment('top');
    (def.wrapCols || []).forEach((c) => ws.getRange(2, c, Math.max(numRows - 1, 50), 1).setWrap(true));
    (def.numberCols || []).forEach((c) => ws.getRange(2, c, 500, 1).setNumberFormat('#,##0'));
    (def.widths || []).forEach((w, i) => ws.setColumnWidth(i + 1, w));
  });

  const entriesWs = ss.getSheetByName('entries');
  const sourcesWs = ss.getSheetByName('sources');
  const fieldsWs = ss.getSheetByName('fields');
  const inboxWs = ss.getSheetByName('inbox');

  const listRule = (values) =>
    SpreadsheetApp.newDataValidation().requireValueInList(values, true).setAllowInvalid(false).build();

  entriesWs.getRange('B2:B500').setDataValidation(listRule(['published', 'draft', 'archived']));
  entriesWs.getRange('J2:J500').setDataValidation(listRule(['true', 'false']));
  entriesWs
    .getRange('N2:N500')
    .setDataValidation(
      listRule([
        'Central Government',
        'Healthcare & Hospitals',
        'Social Services & Employment',
        'Local Government',
        'Education & Research',
        'Justice & Interior',
      ])
    );

  const draftRule = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=$B2="draft"')
    .setBackground('#FEF3C7')
    .setRanges([entriesWs.getRange('A2:R500')])
    .build();
  entriesWs.setConditionalFormatRules([draftRule]);

  const entryIdRule = SpreadsheetApp.newDataValidation()
    .requireValueInRange(entriesWs.getRange('A2:A500'), true)
    .setAllowInvalid(true)
    .build();
  sourcesWs.getRange('A2:A1000').setDataValidation(entryIdRule);
  sourcesWs.getRange('G2:G1000').setDataValidation(listRule(['official', 'press', 'technical', 'legal']));

  fieldsWs.getRange('A2:A100').setDataValidation(listRule(['metric', 'facet']));
  fieldsWs.getRange('E2:E100').setDataValidation(listRule(['count', 'number', 'compact', 'currency_eur', 'currency_usd', 'percent']));
  fieldsWs.getRange('F2:F100').setDataValidation(listRule(['count', 'sum', 'max', 'latest']));
  fieldsWs.getRange('G2:G100').setDataValidation(listRule(['true', 'false']));
  fieldsWs.getRange('J2:K100').setDataValidation(listRule(['true', 'false']));
  inboxWs.getRange('F2:F500').setDataValidation(listRule(['true', 'false']));

  if (initialSheets.length === 1 && initialSheets[0].getLastRow() === 0) {
    ss.deleteSheet(initialSheets[0]);
  }
  ss.setActiveSheet(entriesWs);

  ui.alert(
    'Template initialized!',
    'All 6 tabs have been created.\nNext, connect your repository via Timeline → Configure GitHub…',
    ui.ButtonSet.OK
  );
}

function getStarterTemplateData_() {
  return {
    config: {
      widths: [190, 420, 380],
      wrapCols: [2, 3],
      rows: [
        ['key', 'value', 'notes'],
        ['title', 'French Public-Sector Data Breaches & Cyberattacks', 'Main broadsheet title & RSS title'],
        ['subtitle', 'A documented, source-backed chronology of major data breaches and cyberattacks targeting French ministries, hospitals, welfare agencies, and municipalities.', 'Editorial deck shown beneath the masthead'],
        ['locale', 'en-US', 'BCP-47 locale for date & number formatting'],
        ['theme', 'investigative-newspaper', 'Visual preset: investigative-newspaper | editorial-zine | minimal'],
        ['accent_color', '#8B1E1E', 'Single editorial accent color (#RRGGBB)'],
        ['default_sort', 'desc', 'Default order: desc (newest first) or asc (chronological)'],
        ['site_url', 'https://dtoma.github.io/timeline-kit/fuites', 'Public URL of this timeline subfolder'],
        ['author_name', 'dtoma', 'Author or publication name'],
        ['author_url', 'https://github.com/dtoma', 'Link to your main Ghost blog or profile'],
        ['about_md', 'This chronology documents verified data breaches and cyberattacks affecting French public-sector institutions, referencing official filings (CNIL, CNAF, Légifrance) and press reporting.', 'Short Markdown shown in the About modal'],
        ['methodology_md', 'Scoreboard totals sum published estimates from affected agencies and CNIL disclosures. Because the same citizen may appear in multiple breaches, exposed-record totals reflect cumulative exposures rather than unique individuals.', 'Methodology note for scoreboard counters'],
        ['widget_default_limit', '5', 'Default number of entries shown in the Ghost embed widget'],
        ['embed_allowed_origins', '*', 'Allowed origins for iframe embedding'],
      ],
    },
    fields: {
      widths: [90, 145, 190, 100, 120, 110, 80, 360, 340, 140, 110],
      wrapCols: [8, 9],
      rows: [
        ['kind', 'key', 'label', 'unit', 'format', 'aggregation', 'multi', 'allowed_values', 'disclaimer', 'show_in_scoreboard', 'show_in_card'],
        ['metric', 'incidents', 'Documented incidents', '', 'count', 'count', 'false', '', 'Total published events matching the active filters.', 'true', 'false'],
        ['metric', 'records_exposed', 'Records exposed', 'people', 'compact', 'sum', 'false', '', 'Sum of published estimates; individuals may be affected by multiple separate breaches.', 'true', 'true'],
        ['metric', 'cnil_fine_eur', 'CNIL fines', '€', 'currency_eur', 'sum', 'false', '', 'Cumulative GDPR fines issued by the CNIL for the filtered incidents.', 'true', 'true'],
        ['facet', 'sector', 'Sector', '', '', '', 'false', 'Central Government, Healthcare & Hospitals, Social Services & Employment, Local Government, Education & Research, Justice & Interior', '', 'false', 'true'],
        ['facet', 'attack_type', 'Incident type', '', '', '', 'true', 'Ransomware, Data Exfiltration, Third-Party Vendor, Compromised Access, Misconfiguration, Regulatory Action', '', 'false', 'true'],
        ['facet', 'data_exposed', 'Exposed data', '', '', '', 'true', 'Identity, Social Security Number (NIR), Contact Details, Banking / IBAN, Medical Records, Credentials', '', 'false', 'true'],
      ],
    },
    entries: {
      widths: [230, 100, 105, 115, 320, 210, 440, 180, 220, 90, 180, 160, 160, 180, 220, 220, 130, 120],
      textCols: [3, 4],
      wrapCols: [5, 7],
      numberCols: [17, 18],
      rows: [
        ['id', 'status', 'date', 'disclosed_date', 'title', 'entity', 'summary_md', 'thread_id', 'thread_label', 'highlight', 'image_url', 'image_alt', 'image_credit', 'sector', 'attack_type', 'data_exposed', 'records_exposed', 'cnil_fine_eur'],
        ['2026-01-france-travail-cnil-fine', 'published', '2026-01-22', '2026-01-29', 'CNIL fines France Travail €5 million over 2024 data breach', 'France Travail', 'Following the massive March 2024 breach, France\'s data protection authority (**CNIL**) issued a **€5 million fine** against France Travail (deliberation `SAN-2026-003`) for serious security failures under the GDPR.', 'france-travail-2024', 'France Travail Breach & Enforcement (2024–2026)', 'true', '', '', '', 'Social Services & Employment', 'Regulatory Action', '', '', 5000000],
        ['2024-03-france-travail', 'published', '2024-03-08', '2024-03-13', 'France Travail intrusion exposes personal data of up to 43 million people', 'France Travail', 'France Travail (formerly Pôle emploi) and Cap emploi disclosed a cyberattack exposing personal records spanning 20 years of registered jobseekers—potentially **43 million people**, including names, NIR numbers, and contact details.', 'france-travail-2024', 'France Travail Breach & Enforcement (2024–2026)', 'true', '', '', '', 'Social Services & Employment', 'Compromised Access, Data Exfiltration', 'Identity, Social Security Number (NIR), Contact Details', 43000000, ''],
        ['2026-12-draft-example', 'draft', '2026-12-20', '', '[DRAFT] Unverified local incident note', 'Municipality', 'Private note captured on mobile: stays exclusively in Google Sheets until status is set to published.', '', '', 'false', '', '', '', 'Local Government', 'Ransomware', '', '', ''],
      ],
    },
    sources: {
      widths: [230, 340, 150, 115, 380, 260, 105],
      textCols: [4],
      wrapCols: [2],
      rows: [
        ['entry_id', 'title', 'publisher', 'published_date', 'url', 'archive_url', 'kind'],
        ['2026-01-france-travail-cnil-fine', 'Violation de données : sanction de 5 millions d\'euros à l\'encontre de France Travail (FR)', 'CNIL', '2026-01-29', 'https://www.cnil.fr/fr/violation-de-donnees-sanction-5millions-france-travail', '', 'official'],
        ['2024-03-france-travail', 'France Travail : la CNIL enquête sur la fuite de données (FR)', 'CNIL', '2024-03-13', 'https://www.cnil.fr/fr/france-travail-la-cnil-enquete-sur-la-fuite-de-donnees-et-donne-des-conseils-pour-se-proteger', '', 'official'],
      ],
    },
    glossary: {
      widths: [140, 260, 440, 280],
      wrapCols: [2, 3],
      rows: [
        ['term', 'aliases', 'definition_md', 'url'],
        ['CNIL', 'Commission nationale de l\'informatique et des libertés', 'France\'s independent data protection authority responsible for enforcing GDPR and investigating personal data breaches.', 'https://www.cnil.fr/en/home'],
        ['NIR', 'Social Security Number', 'France\'s 15-digit national identification number used for social security and healthcare—highly sensitive for identity fraud.', 'https://www.cnil.fr/fr/definition/nir'],
        ['GDPR', 'RGPD', 'European Union General Data Protection Regulation requiring breach notification within 72 hours and technical security safeguards.', 'https://www.cnil.fr/en/home'],
      ],
    },
    inbox: {
      widths: [120, 280, 180, 320, 380, 100],
      textCols: [1],
      wrapCols: [2, 5],
      rows: [
        ['captured_at', 'title_hint', 'entity', 'source_url', 'quick_notes', 'processed'],
        ['2027-01-01', 'Example: link captured from phone', 'Agency X', 'https://www.cnil.fr/', '100% private tab: never exported to GitHub.', 'false'],
      ],
    },
  };
}
