/**
 * @OnlyCurrentDoc
 *
 * Google Apps Script — Publication privée en 1 clic vers GitHub (sans partage public de la feuille).
 *
 * Sécurité & vie privée :
 *   • @OnlyCurrentDoc restreint les permissions Google Apps Script à CETTE SEULE feuille.
 *   • Votre Google Sheet reste 100 % privée (« Accès limité »).
 *   • Les lignes « draft » / « archived », leurs sources et l'onglet « inbox » ne quittent JAMAIS la feuille.
 *   • Un seul commit GitHub atomique (API Git Data) est créé via un Fine-Grained PAT limité à UN seul dépôt
 *     (permission « Contents: Read and write » uniquement).
 *
 * Installation :
 *   1. Créez une nouvelle Google Sheet privée (ou importez le fichier .xlsx).
 *   2. Extensions -> Apps Script -> collez ce fichier dans Code.gs et enregistrez.
 *   3. Rechargez la feuille : le menu « Chronologie » apparaît.
 *   4. (Optionnel sur feuille vierge) Chronologie -> Initialiser le modèle…
 *   5. Chronologie -> Configurer GitHub… puis Chronologie -> Publier la chronologie.
 */

const PROP_REPO = 'TIMELINE_GH_REPO';         // ex: dtoma/fuites-service-public
const PROP_BRANCH = 'TIMELINE_GH_BRANCH';     // défaut: main
const PROP_DATA_DIR = 'TIMELINE_GH_DATA_DIR'; // défaut: data
const PROP_TOKEN = 'TIMELINE_GH_TOKEN';       // Fine-grained PAT (Contents: Read & write sur 1 dépôt)

const PUBLISHED_TABS = ['config', 'fields', 'entries', 'sources', 'glossary'];
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_RE = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/;

// ---------------------------------------------------------------------------
// Menu Google Sheets
// ---------------------------------------------------------------------------

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Chronologie')
    .addItem('Publier la chronologie', 'publishTimeline')
    .addItem('Vérifier les données', 'validateSheetData')
    .addSeparator()
    .addItem('Configurer GitHub…', 'configureGitHub')
    .addItem('Effacer la configuration GitHub', 'clearGitHubConfig')
    .addSeparator()
    .addItem('Initialiser le modèle (feuille vierge)', 'bootstrapTemplate')
    .addToUi();
}

// ---------------------------------------------------------------------------
// Configuration GitHub (stockée hors des cellules dans DocumentProperties)
// ---------------------------------------------------------------------------

function configureGitHub() {
  const ui = SpreadsheetApp.getUi();
  const props = PropertiesService.getDocumentProperties();

  const currentRepo = props.getProperty(PROP_REPO) || '';
  const currentBranch = props.getProperty(PROP_BRANCH) || 'main';
  const currentDir = props.getProperty(PROP_DATA_DIR) || 'data';

  const repoRes = ui.prompt(
    'Configuration GitHub (1/4)',
    `Dépôt cible (propriétaire/nom)${currentRepo ? ` [actuel : ${currentRepo}]` : ''} :`,
    ui.ButtonSet.OK_CANCEL
  );
  if (repoRes.getSelectedButton() !== ui.Button.OK) return;
  const repo = repoRes.getResponseText().trim() || currentRepo;
  if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) {
    ui.alert('Format de dépôt invalide. Utilisez « propriétaire/nom » (ex: dtoma/fuites-service-public).');
    return;
  }

  const branchRes = ui.prompt(
    'Configuration GitHub (2/4)',
    `Branche cible [défaut : ${currentBranch}] :`,
    ui.ButtonSet.OK_CANCEL
  );
  if (branchRes.getSelectedButton() !== ui.Button.OK) return;
  const branch = branchRes.getResponseText().trim() || currentBranch;

  const dirRes = ui.prompt(
    'Configuration GitHub (3/4)',
    `Dossier de destination dans le dépôt [défaut : ${currentDir}] :`,
    ui.ButtonSet.OK_CANCEL
  );
  if (dirRes.getSelectedButton() !== ui.Button.OK) return;
  const dataDir = (dirRes.getResponseText().trim() || currentDir).replace(/^\/+|\/+$/g, '');

  const tokenRes = ui.prompt(
    'Configuration GitHub (4/4)',
    'Fine-grained PAT (limité à CE dépôt, permission « Contents: Read and write »).\nLaissez vide pour conserver le jeton actuel :',
    ui.ButtonSet.OK_CANCEL
  );
  if (tokenRes.getSelectedButton() !== ui.Button.OK) return;
  const token = tokenRes.getResponseText().trim() || props.getProperty(PROP_TOKEN) || '';
  if (!token) {
    ui.alert('Un jeton GitHub (Fine-grained PAT) est requis.');
    return;
  }

  props.setProperties({
    [PROP_REPO]: repo,
    [PROP_BRANCH]: branch,
    [PROP_DATA_DIR]: dataDir,
    [PROP_TOKEN]: token,
  });

  ui.alert(
    'Configuration enregistrée',
    `Cible : ${repo} (branche ${branch}, dossier ${dataDir}/).\nVotre Google Sheet peut rester 100 % privée.`,
    ui.ButtonSet.OK
  );
}

function clearGitHubConfig() {
  const ui = SpreadsheetApp.getUi();
  const res = ui.alert(
    'Effacer la configuration GitHub',
    'Supprimer le dépôt et le jeton GitHub enregistrés dans cette feuille ?',
    ui.ButtonSet.YES_NO
  );
  if (res !== ui.Button.YES) return;

  PropertiesService.getDocumentProperties().deleteAllProperties();
  ui.alert('Configuration GitHub effacée.');
}

// ---------------------------------------------------------------------------
// Extraction, filtrage (published uniquement) & validation
// ---------------------------------------------------------------------------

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

/**
 * Lit les 5 onglets publiables, valide la cohérence, et filtre strictement
 * les entrées « published » ainsi que leurs seules citations liées.
 */
function buildPublishedExport_(ss) {
  const timeZone = ss.getSpreadsheetTimeZone();
  const errors = [];
  const warnings = [];
  const tabs = {};

  for (let i = 0; i < PUBLISHED_TABS.length; i++) {
    const name = PUBLISHED_TABS[i];
    const sheet = ss.getSheetByName(name);
    if (!sheet) {
      errors.push(`Onglet obligatoire manquant : "${name}".`);
    } else {
      tabs[name] = readNormalizedTab_(sheet, timeZone);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors, warnings, files: {}, stats: {} };
  }

  // 1. Config : vérifier le titre
  const cfgKeyIdx = tabs.config.headers.indexOf('key');
  const cfgValIdx = tabs.config.headers.indexOf('value');
  let hasTitle = false;
  if (cfgKeyIdx < 0 || cfgValIdx < 0) {
    errors.push('config : colonnes "key" et "value" requises.');
  } else {
    tabs.config.rows.forEach((r) => {
      if (r.cells[cfgKeyIdx] === 'title' && r.cells[cfgValIdx]) hasTitle = true;
    });
    if (!hasTitle) errors.push('config : clé "title" manquante ou vide.');
  }

  // 2. Entries : valider et ne conserver QUE status === "published"
  const eH = tabs.entries.headers;
  const eCol = (k) => eH.indexOf(k);
  ['id', 'status', 'date', 'title', 'summary_md'].forEach((req) => {
    if (eCol(req) < 0) errors.push(`entries : colonne obligatoire "${req}" manquante.`);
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
        errors.push(`entries L${r.rowNum} : id invalide "${id}" (minuscules, chiffres et tirets uniquement).`);
        return;
      }
      if (seenIds[id]) {
        errors.push(`entries L${r.rowNum} : id en doublon "${id}".`);
        return;
      }
      seenIds[id] = true;

      if (status !== 'published') {
        draftCount++;
        return; // Reste strictement privé dans Google Sheets
      }

      if (!DATE_RE.test(dateStr)) {
        errors.push(`entries L${r.rowNum} (${id}) : date invalide "${dateStr}" (format YYYY-MM-DD, YYYY-MM ou YYYY).`);
      }
      if (disclosedStr && !DATE_RE.test(disclosedStr)) {
        errors.push(`entries L${r.rowNum} (${id}) : disclosed_date invalide "${disclosedStr}".`);
      }
      if (!title) errors.push(`entries L${r.rowNum} (${id}) : titre manquant.`);
      if (!summary) errors.push(`entries L${r.rowNum} (${id}) : summary_md manquant.`);

      publishedIds[id] = true;
      publishedEntryRows.push(r.cells);
    });
  }

  // 3. Sources : ne conserver QUE les citations liées à des entrées publiées
  const sH = tabs.sources.headers;
  const sEntryIdx = sH.indexOf('entry_id');
  const sUrlIdx = sH.indexOf('url');
  const publishedSourceRows = [sH];
  const citedPublishedIds = {};
  let skippedDraftSources = 0;

  if (sEntryIdx < 0 || sUrlIdx < 0) {
    errors.push('sources : colonnes "entry_id" et "url" requises.');
  } else {
    tabs.sources.rows.forEach((r) => {
      const eid = r.cells[sEntryIdx] || '';
      const url = r.cells[sUrlIdx] || '';

      if (!seenIds[eid]) {
        warnings.push(`sources L${r.rowNum} : entry_id "${eid}" introuvable dans entries (ignorée).`);
        return;
      }
      if (!publishedIds[eid]) {
        skippedDraftSources++;
        return; // Citation d'un brouillon : ne quitte pas la feuille
      }
      if (!/^https?:\/\//i.test(url)) {
        errors.push(`sources L${r.rowNum} (${eid}) : URL invalide "${url}".`);
        return;
      }
      citedPublishedIds[eid] = true;
      publishedSourceRows.push(r.cells);
    });
  }

  Object.keys(publishedIds).forEach((id) => {
    if (!citedPublishedIds[id]) {
      warnings.push(`entries (${id}) : aucune source liée dans l'onglet sources.`);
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
        `OK — ${result.stats.publishedEntries} entrée(s) publiée(s), ` +
          `${result.stats.publishedSources} source(s), ` +
          `${result.stats.glossaryTerms} terme(s) de glossaire.`
      );
      if (result.stats.excludedDrafts > 0) {
        lines.push(
          `Confidentiel — ${result.stats.excludedDrafts} brouillon(s) et ` +
            `${result.stats.excludedDraftSources} source(s) associée(s) resteront privés dans cette feuille.`
        );
      }
    } else {
      lines.push(`ERREURS (${result.errors.length}) :\n• ` + result.errors.join('\n• '));
    }
    if (result.warnings.length > 0) {
      lines.push(`\nAVERTISSEMENTS (${result.warnings.length}) :\n• ` + result.warnings.join('\n• '));
    }
    ui.alert('Vérification de la chronologie', lines.join('\n'), ui.ButtonSet.OK);
  }

  return result;
}

// ---------------------------------------------------------------------------
// Publication atomique vers GitHub (API Git Data : 1 seul commit)
// ---------------------------------------------------------------------------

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
  } catch (e) {
    // non-JSON response
  }
  if (code < 200 || code >= 300) {
    const msg = (json && json.message) || text || `HTTP ${code}`;
    throw new Error(`GitHub API (${method} ${apiPath}) -> HTTP ${code} : ${msg}`);
  }
  return json;
}

function encodeBase64Utf8_(text) {
  return Utilities.base64Encode(Utilities.newBlob(text, 'text/csv; charset=utf-8').getBytes());
}

function commitFilesAtomically_(repo, branch, dataDir, filesMap, token, commitMessage) {
  // 1. Lire la référence HEAD de la branche
  const ref = ghRequest_('get', `/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`, token);
  const baseCommitSha = ref.object.sha;

  // 2. Lire l'arbre Git du dernier commit
  const baseCommit = ghRequest_('get', `/repos/${repo}/git/commits/${baseCommitSha}`, token);
  const baseTreeSha = baseCommit.tree.sha;

  // 3. Créer un blob UTF-8 pour chaque fichier CSV publié
  const treeEntries = Object.keys(filesMap).map((filename) => {
    const blob = ghRequest_('post', `/repos/${repo}/git/blobs`, token, {
      content: encodeBase64Utf8_(filesMap[filename]),
      encoding: 'base64',
    });
    const repoPath = dataDir ? `${dataDir}/${filename}` : filename;
    return {
      path: repoPath,
      mode: '100644',
      type: 'blob',
      sha: blob.sha,
    };
  });

  // 4. Créer le nouvel arbre basé sur baseTreeSha
  const newTree = ghRequest_('post', `/repos/${repo}/git/trees`, token, {
    base_tree: baseTreeSha,
    tree: treeEntries,
  });

  // Si aucun octet n'a changé dans les données publiées, inutile de créer un commit vide
  if (newTree.sha === baseTreeSha) {
    return { changed: false, sha: baseCommitSha };
  }

  // 5. Créer le commit
  const newCommit = ghRequest_('post', `/repos/${repo}/git/commits`, token, {
    message: commitMessage,
    tree: newTree.sha,
    parents: [baseCommitSha],
  });

  // 6. Avancer la branche
  ghRequest_('patch', `/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, token, {
    sha: newCommit.sha,
    force: false,
  });

  return { changed: true, sha: newCommit.sha };
}

function publishTimeline() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const props = PropertiesService.getDocumentProperties();

  const repo = props.getProperty(PROP_REPO);
  const branch = props.getProperty(PROP_BRANCH) || 'main';
  const dataDir = props.getProperty(PROP_DATA_DIR) || 'data';
  const token = props.getProperty(PROP_TOKEN);

  if (!repo || !token) {
    ui.alert('Configurez d’abord GitHub via Chronologie → Configurer GitHub…');
    return;
  }

  const check = validateSheetData(true);
  if (!check.ok) return;

  const isoNow = Utilities.formatDate(new Date(), 'UTC', "yyyy-MM-dd'T'HH:mm:ss'Z'");
  const commitMsg =
    `chore(timeline): publish ${check.stats.publishedEntries} entries ` +
    `(${check.stats.publishedSources} sources) — ${isoNow}`;

  try {
    const res = commitFilesAtomically_(repo, branch, dataDir, check.files, token, commitMsg);
    if (!res.changed) {
      ui.alert(
        'Aucun changement à publier',
        'Les données publiées sont déjà identiques à la dernière version sur GitHub.',
        ui.ButtonSet.OK
      );
      return;
    }

    const shortSha = res.sha.slice(0, 7);
    const lines = [
      `Commit ${shortSha} poussé vers ${repo} (${branch}:${dataDir}/).`,
      `• ${check.stats.publishedEntries} entrée(s) publiée(s), ${check.stats.publishedSources} source(s).`,
      `• ${check.stats.excludedDrafts} brouillon(s) conservé(s) en privé dans cette feuille.`,
      `\nGitHub Actions va reconstruire et déployer votre chronologie d'ici ~25 secondes.`,
    ];
    if (check.warnings.length > 0) {
      lines.push(`\nAvertissements (${check.warnings.length}) :\n• ` + check.warnings.join('\n• '));
    }
    ui.alert('Publication lancée !', lines.join('\n'), ui.ButtonSet.OK);
  } catch (err) {
    ui.alert('Échec de la publication', String(err.message || err), ui.ButtonSet.OK);
  }
}

// ---------------------------------------------------------------------------
// Initialisation d'une feuille vierge sans import de fichier ni plugin externe
// ---------------------------------------------------------------------------

function bootstrapTemplate() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const existing = PUBLISHED_TABS.concat(['inbox']).filter((name) => ss.getSheetByName(name));
  if (existing.length > 0) {
    ui.alert(
      'Onglets déjà présents',
      `Les onglets suivants existent déjà : ${existing.join(', ')}.\n` +
        'Pour éviter toute perte de données, lancez cette action sur une feuille vierge.',
      ui.ButtonSet.OK
    );
    return;
  }

  const confirm = ui.alert(
    'Initialiser le modèle de chronologie',
    'Créer les 6 onglets (entries, sources, fields, glossary, config, inbox) avec des exemples du service public français et les listes déroulantes ?',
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

    // Formater les colonnes de dates en texte brut avant d'écrire
    if (def.textCols) {
      def.textCols.forEach((colIdx) => {
        ws.getRange(2, colIdx, 500, 1).setNumberFormat('@');
      });
    }

    ws.getRange(1, 1, numRows, numCols).setValues(def.rows);
    ws.setFrozenRows(1);

    // Style journal d'investigation (en-tête charbon)
    const headerRange = ws.getRange(1, 1, 1, numCols);
    headerRange
      .setBackground('#1C1917')
      .setFontColor('#FAF9F6')
      .setFontWeight('bold')
      .setVerticalAlignment('middle');
    ws.setRowHeight(1, 28);

    if (numRows > 1) {
      ws.getRange(2, 1, numRows - 1, numCols).setVerticalAlignment('top');
    }

    (def.wrapCols || []).forEach((colIdx) => {
      ws.getRange(2, colIdx, Math.max(numRows - 1, 50), 1).setWrap(true);
    });
    (def.numberCols || []).forEach((colIdx) => {
      ws.getRange(2, colIdx, 500, 1).setNumberFormat('#,##0');
    });
    (def.widths || []).forEach((w, i) => ws.setColumnWidth(i + 1, w));
  });

  // Listes déroulantes de validation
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
        'État & Ministères',
        'Santé & Hôpitaux',
        'Social & Emploi',
        'Collectivités',
        'Éducation & Recherche',
        'Justice & Intérieur',
      ])
    );

  // Mise en forme conditionnelle : surligner les brouillons en jaune clair
  const draftRule = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=$B2="draft"')
    .setBackground('#FEF3C7')
    .setRanges([entriesWs.getRange('A2:R500')])
    .build();
  entriesWs.setConditionalFormatRules([draftRule]);

  // Menu déroulant dynamique des entry_id dans sources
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

  // Supprimer l'onglet vierge initial ("Feuille 1" / "Sheet1") s'il est vide
  if (initialSheets.length === 1 && initialSheets[0].getLastRow() === 0) {
    ss.deleteSheet(initialSheets[0]);
  }
  ss.setActiveSheet(entriesWs);

  ui.alert(
    'Modèle initialisé !',
    'Les 6 onglets ont été créés avec 6 exemples publiés et 1 brouillon.\n' +
      'Configurez ensuite GitHub via Chronologie → Configurer GitHub…',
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
        ['title', 'Fuites & Cyberattaques — Service Public Français', "Titre principal affiché dans l'en-tête et le flux RSS"],
        [
          'subtitle',
          'Chronologie documentée et sourcée des violations de données et cyberattaques touchant les administrations, hôpitaux et collectivités en France.',
          'Sous-titre éditorial affiché sous le titre',
        ],
        ['locale', 'fr-FR', 'Locale BCP-47 utilisée pour le formatage des dates et nombres'],
        ['theme', 'investigative-newspaper', 'Thème visuel : investigative-newspaper | editorial-zine | minimal'],
        ['accent_color', '#8B1E1E', "Couleur d'accent unique (#RRGGBB)"],
        ['default_sort', 'desc', 'Ordre par défaut : desc (plus récent en premier) ou asc'],
        ['site_url', 'https://fuites.example.fr', 'URL publique finale du sous-domaine'],
        ['author_name', 'Votre Nom', 'Nom ou rédaction affiché en pied de page et dans le flux RSS'],
        ['author_url', 'https://example.fr', 'Lien vers votre blog Ghost principal'],
        [
          'about_md',
          'Cette chronologie recense les violations de données et cyberattaques documentées visant le service public français (État, hôpitaux, organismes sociaux, collectivités).',
          'Texte Markdown court affiché dans À propos',
        ],
        [
          'methodology_md',
          "Les compteurs cumulent les estimations publiées par les organismes ou la CNIL. Une même personne pouvant être touchée par plusieurs incidents successifs, le total des dossiers exposés représente une somme d'expositions.",
          'Note méthodologique affichée en infobulle',
        ],
        ['widget_default_limit', '5', "Nombre d'incidents affichés dans le widget embarquable Ghost"],
        ['embed_allowed_origins', '*', "Origines autorisées pour l'intégration iframe"],
      ],
    },
    fields: {
      widths: [90, 145, 190, 100, 120, 110, 80, 360, 340, 140, 110],
      wrapCols: [8, 9],
      rows: [
        ['kind', 'key', 'label', 'unit', 'format', 'aggregation', 'multi', 'allowed_values', 'disclaimer', 'show_in_scoreboard', 'show_in_card'],
        ['metric', 'incidents', 'Incidents recensés', '', 'count', 'count', 'false', '', "Nombre d'incidents publiés correspondant aux filtres actifs.", 'true', 'false'],
        ['metric', 'records_exposed', 'Dossiers exposés', 'personnes', 'compact', 'sum', 'false', '', 'Somme des estimations publiées ; une même personne peut apparaître dans plusieurs fuites.', 'true', 'true'],
        ['metric', 'cnil_fine_eur', 'Sanctions CNIL', '€', 'currency_eur', 'sum', 'false', '', 'Montant cumulé des amendes publiées par la CNIL liées aux incidents filtrés.', 'true', 'true'],
        ['facet', 'sector', 'Secteur', '', '', '', 'false', 'État & Ministères, Santé & Hôpitaux, Social & Emploi, Collectivités, Éducation & Recherche, Justice & Intérieur', '', 'false', 'true'],
        ['facet', 'attack_type', "Type d'incident", '', '', '', 'true', 'Ransomware, Exfiltration / Fuite, Prestataire tiers, Accès compromis, Erreur de configuration, Sanction / Suivi', '', 'false', 'true'],
        ['facet', 'data_exposed', 'Données exposées', '', '', '', 'true', 'Identité, NIR (Sécu), Coordonnées, Bancaire / IBAN, Médical, Identifiants', '', 'false', 'true'],
      ],
    },
    entries: {
      widths: [230, 100, 105, 115, 320, 210, 440, 180, 220, 90, 180, 160, 160, 180, 220, 220, 130, 120],
      textCols: [3, 4],
      wrapCols: [5, 7],
      numberCols: [17, 18],
      rows: [
        [
          'id', 'status', 'date', 'disclosed_date', 'title', 'entity', 'summary_md',
          'thread_id', 'thread_label', 'highlight', 'image_url', 'image_alt', 'image_credit',
          'sector', 'attack_type', 'data_exposed', 'records_exposed', 'cnil_fine_eur',
        ],
        [
          '2026-10-cnaf-vacaf', 'published', '2026-10-10', '2026-10-10',
          'Incident de cybersécurité sur la plateforme Vacaf de la CNAF', 'CNAF / Vacaf',
          "La Caisse nationale des allocations familiales (CNAF) annonce un incident de cybersécurité touchant le service **Vacaf**, conduisant à la suspension temporaire des nouvelles réservations sur `vacaf.org`.\n\nLa CNAF précise que la plateforme est isolée du système d'information principal des CAF et que le versement des prestations n'est pas affecté.",
          '', '', 'false', '', '', '', 'Social & Emploi', 'Accès compromis', '', '', '',
        ],
        [
          '2026-01-france-travail-sanction-cnil', 'published', '2026-01-22', '2026-01-29',
          "La CNIL inflige une amende de 5 millions d'euros à France Travail", 'France Travail',
          "À la suite de la violation massive de mars 2024, la CNIL prononce une sanction de **5 millions d'euros** à l'encontre de France Travail (délibération `SAN-2026-003`) pour manquements graves aux obligations de sécurité prévues par le RGPD.",
          'france-travail-2024', 'Affaire France Travail (2024–2026)', 'true', '', '', '', 'Social & Emploi', 'Sanction / Suivi', '', '', 5000000,
        ],
        [
          '2024-03-france-travail', 'published', '2024-03-08', '2024-03-13',
          "Intrusion chez France Travail : jusqu'à 43 millions de personnes concernées", 'France Travail',
          "France Travail (ex-Pôle emploi) et Cap emploi révèlent une cyberattaque ayant permis l'accès aux données personnelles des personnes inscrites au cours des vingt dernières années, soit potentiellement **43 millions de personnes**.\n\nLes données compromises incluent l'état civil, le NIR, l'identifiant France Travail, les adresses postales et électroniques ainsi que les numéros de téléphone.",
          'france-travail-2024', 'Affaire France Travail (2024–2026)', 'true', '', '', '', 'Social & Emploi', 'Accès compromis, Exfiltration / Fuite', 'Identité, NIR (Sécu), Coordonnées', 43000000, '',
        ],
        [
          '2023-08-pole-emploi-majorel', 'published', '2023-08-23', '2023-08-23',
          "Fuite chez le prestataire Majorel : 10 millions de demandeurs d'emploi exposés", 'Pôle emploi / Majorel',
          "Pôle emploi confirme une fuite de données liée à un incident chez son prestataire **Majorel**, exposant des fichiers concernant environ **10 millions de personnes** inscrites avant février 2022.",
          '', '', 'false', '', '', '', 'Social & Emploi', 'Prestataire tiers, Exfiltration / Fuite', 'Identité, NIR (Sécu)', 10000000, '',
        ],
        [
          '2022-08-chsf-corbeil-essonnes', 'published', '2022-08-21', '2022-08-22',
          'Ransomware LockBit 3.0 au Centre hospitalier Sud Francilien de Corbeil-Essonnes', 'CH Sud Francilien (Corbeil-Essonnes)',
          "Dans la nuit du 20 au 21 août 2022, le Centre hospitalier Sud Francilien (CHSF) est paralysé par le ransomware **LockBit 3.0**, contraignant l'établissement à déclencher son plan blanc. L'hôpital refuse de payer la rançon exigée ; des données volées sont diffusées à partir du 23 septembre 2022.",
          '', '', 'true', '', '', '', 'Santé & Hôpitaux', 'Ransomware, Exfiltration / Fuite', 'Identité, NIR (Sécu), Médical', '', '',
        ],
        [
          '2021-09-aphp-covid', 'published', '2021-09-15', '2021-09-15',
          "Vol des données de 1,4 million de personnes testées Covid-19 via l'AP-HP", 'AP-HP',
          "L'Assistance Publique–Hôpitaux de Paris (AP-HP) révèle le vol d'un fichier contenant les données personnelles de **1,4 million de personnes** ayant effectué un test de dépistage Covid-19 en Île-de-France à la mi-2020.",
          '', '', 'false', '', '', '', 'Santé & Hôpitaux', 'Exfiltration / Fuite', 'Identité, NIR (Sécu), Coordonnées, Médical', 1400000, '',
        ],
        [
          '2026-12-brouillon-exemple', 'draft', '2026-12-20', '',
          "[BROUILLON] Exemple d'entrée en cours de vérification", 'Collectivité locale',
          'Note privée capturée rapidement : cette ligne reste exclusivement dans Google Sheets tant que status != published.',
          '', '', 'false', '', '', '', 'Collectivités', 'Ransomware', '', '', '',
        ],
      ],
    },
    sources: {
      widths: [230, 340, 150, 115, 380, 260, 105],
      textCols: [4],
      wrapCols: [2],
      rows: [
        ['entry_id', 'title', 'publisher', 'published_date', 'url', 'archive_url', 'kind'],
        ['2026-10-cnaf-vacaf', 'Communiqué : Incident de cybersécurité concernant le service Vacaf (PDF)', 'CNAF', '2026-10-10', 'https://www.caf.fr/sites/default/files/medias/cnaf/Nous_connaitre/Presse/2026/261010%20CPIncident%20de%20cybers%C3%A9curit%C3%A9%20concernant%20Vacaf.pdf', '', 'official'],
        ['2026-01-france-travail-sanction-cnil', "Violation de données : sanction de 5 millions d'euros à l'encontre de France Travail", 'CNIL', '2026-01-29', 'https://www.cnil.fr/fr/violation-de-donnees-sanction-5millions-france-travail', '', 'official'],
        ['2026-01-france-travail-sanction-cnil', 'Délibération SAN-2026-003 du 22 janvier 2026', 'Légifrance', '2026-01-29', 'https://www.legifrance.gouv.fr/cnil/id/CNILTEXT000053408671', '', 'legal'],
        ['2024-03-france-travail', 'France Travail : la CNIL enquête sur la fuite de données', 'CNIL', '2024-03-13', 'https://www.cnil.fr/fr/france-travail-la-cnil-enquete-sur-la-fuite-de-donnees-et-donne-des-conseils-pour-se-proteger', '', 'official'],
        ['2024-03-france-travail', "France Travail et Cap emploi victimes d'une cyberattaque", 'France Travail', '2024-03-13', 'https://www.francetravail.org/accueil/communiques/2024/france-travail-et-cap-emploi-victimes-dune-cyberattaque.html', '', 'official'],
        ['2023-08-pole-emploi-majorel', 'Pôle Emploi : un vol de fichier chez Majorel', 'LeMagIT', '2023-09-05', 'https://www.lemagit.fr/actualites/366549597/Cyberattaque-Pole-Emploi-pris-dans-la-tourmente-de-la-campagne-MOVEit-de-Cl0p', '', 'press'],
        ['2023-08-pole-emploi-majorel', "Piratage de Pôle Emploi : les données de 10 millions d'utilisateurs mises en vente", 'InCyber News', '2023-08-31', 'https://incyber.org/article/piratage-de-pole-emploi-les-donnees-de-10-millions-dutilisateurs-mises-en-vente/', '', 'press'],
        ['2022-08-chsf-corbeil-essonnes', "Cyberattaque de l'hôpital de Corbeil-Essonnes", 'Public Sénat', '2022-09-13', 'https://www.publicsenat.fr/actualites/societe/cyberattaque-de-l-hopital-de-corbeil-essonnes-lockbit-contribue-a-attaquer-les', '', 'press'],
        ['2022-08-chsf-corbeil-essonnes', 'CHSF : la cyberattaque est revendiquée sur la vitrine de LockBit 3.0', 'LeMagIT', '2022-09-12', 'https://www.lemagit.fr/actualites/252524348/CHSF-la-cyberattaque-est-revendiquee-chez-LockBit-30', '', 'technical'],
        ['2021-09-aphp-covid', "Fuite de données de santé de l'AP-HP : que pouvez-vous faire si vous êtes concerné ?", 'CNIL', '2021-09-21', 'https://www.cnil.fr/fr/fuite-de-donnees-de-sante-ap-hp-que-pouvez-vous-faire-si-vous-etes-concerne', '', 'official'],
      ],
    },
    glossary: {
      widths: [140, 260, 440, 280],
      wrapCols: [2, 3],
      rows: [
        ['term', 'aliases', 'definition_md', 'url'],
        ['CNIL', "Commission nationale de l'informatique et des libertés", "Autorité administrative indépendante française chargée de veiller à la protection des données personnelles et d'appliquer le RGPD.", 'https://www.cnil.fr/'],
        ['NIR', 'numéro de Sécurité sociale, numéro INSEE', "Numéro d'inscription au répertoire national d'identification des personnes physiques (15 chiffres), identifiant hautement sensible.", 'https://www.cnil.fr/fr/definition/nir'],
        ['ANSSI', "Agence nationale de la sécurité des systèmes d'information", 'Autorité nationale française en matière de cybersécurité et de cyberdéfense.', 'https://cyber.gouv.fr/'],
        ['CERT-FR', "Centre gouvernemental de veille, d'alerte et de réponse aux attaques informatiques", "Équipe de réponse aux incidents informatiques rattachée à l'ANSSI.", 'https://www.cert.ssi.gouv.fr/'],
        ['Ransomware', 'rançongiciel, rançongiciels', "Logiciel malveillant chiffrant les systèmes d'une organisation — souvent doublé d'une exfiltration de données — afin d'extorquer une rançon.", 'https://www.cybermalveillance.gouv.fr/'],
        ['RGPD', 'Règlement général sur la protection des données', 'Cadre juridique européen encadrant les données personnelles et imposant la notification des violations à la CNIL sous 72 heures.', 'https://www.cnil.fr/fr/reglement-europeen-protection-donnees'],
      ],
    },
    inbox: {
      widths: [120, 280, 180, 320, 380, 100],
      textCols: [1],
      wrapCols: [2, 5],
      rows: [
        ['captured_at', 'title_hint', 'entity', 'source_url', 'quick_notes', 'processed'],
        ['2026-12-31', 'Exemple : lien capturé depuis le téléphone', 'Organisme X', 'https://www.cnil.fr/', "Onglet 100 % privé : jamais exporté vers GitHub.", 'false'],
      ],
    },
  };
}
