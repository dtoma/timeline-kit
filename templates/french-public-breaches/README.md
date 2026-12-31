# Template : Fuites & Cyberattaques — Service Public Français

Ce dossier contient le modèle Google Sheets (CSV + `.xlsx` prêt à importer) et la procédure de publication **100 % privée** (votre feuille Google Sheets reste en accès limité ; seuls les contenus `published` sont poussés vers votre dépôt GitHub).

## Contenu des onglets

| Onglet | Rôle | Exporté vers GitHub ? |
| :--- | :--- | :--- |
| **`entries`** | Les événements de la chronologie (`published`, `draft`, `archived`) | **Uniquement les lignes `published`** |
| **`sources`** | Les citations officielles et de presse liées par `entry_id` | **Uniquement les citations liées aux entrées `published`** |
| **`fields`** | Définit les **compteurs dynamiques** (`metric`) et les **filtres** (`facet`) | Oui |
| **`glossary`** | Glossaire auto-lié dans les résumés (CNIL, NIR, ANSSI, CERT-FR, RGPD, Ransomware…) | Oui |
| **`config`** | Titre, sous-titre, thème (`investigative-newspaper`), couleur d'accent, URL du sous-domaine | Oui |
| **`inbox`** | Capture rapide depuis le téléphone (ou via un Google Form) | **Jamais (100 % privé)** |

## Mise en place privée en 3 minutes (aucun partage public, aucun plugin OAuth large)

1. **Créer votre feuille privée** — deux options au choix :
   - **Option rapide (feuille vierge) :** Créez une nouvelle Google Sheet privée, ouvrez *Extensions → Apps Script*, collez [`apps-script/publish.gs`](../../apps-script/publish.gs), enregistrez, rechargez la feuille, puis cliquez sur **Chronologie → Initialiser le modèle (feuille vierge)**.
   - **Option import `.xlsx` :** Importez `french-public-breaches-template.xlsx` dans Google Drive (*Fichier → Enregistrer au format Google Sheets*), puis collez `apps-script/publish.gs` dans *Extensions → Apps Script*.
2. **Autoriser uniquement cette feuille :** Grâce à la directive `@OnlyCurrentDoc`, Google Apps Script ne demande l'accès **qu'à cette seule feuille** (aucun accès au reste de votre Drive). Gardez le partage en **Accès limité**.
3. **Configurer GitHub :** Créez un [Fine-grained Personal Access Token](https://github.com/settings/personal-access-tokens/new) limité à **ce seul dépôt** avec la permission **Contents: Read and write**, puis cliquez sur **Chronologie → Configurer GitHub…** dans votre feuille.
4. **Publier en 1 clic :** Cliquez sur **Chronologie → Publier la chronologie**. Le script valide les données, écarte les brouillons/`inbox`, et crée **un seul commit atomique** dans `data/` (qui déclenche le build statique GitHub Actions).

## Tester la compilation localement

```bash
# Depuis les CSV d'exemple
npm run build:data:sample

# Depuis le dossier data/ poussé par Apps Script
npm run build:data
```
