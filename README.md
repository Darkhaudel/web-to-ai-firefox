# Web to AI — Extension Firefox (Manifest V3)

> **Extrayez proprement des articles web, des pages entières, des sous-titres et des commentaires YouTube en Markdown ou PDF, regroupez-les en dossiers thématiques et livrez un fichier propre à n'importe quelle IA (Gemini, ChatGPT, Claude, NotebookLM, Perplexity…).**

Portage Firefox (Desktop, Manifest V3, Firefox 140+) de l'extension Chrome **Web to AI** (`v1.2.3`, commit source `93aba9f`).

Dépôt GitHub : https://github.com/Darkhaudel/web-to-ai-firefox.git

---

## 🎯 Fonctionnalités (v1.2.3)

### 1. Panneau latéral Firefox (`sidebar_action`) & Extraction Web
- 📌 **Panneau latéral intégré** : s'ouvre/se ferme d'un clic sur l'icône de barre d'outils (`sidebarAction.toggle()`), reste ancré à côté de la page et se met à jour automatiquement au changement d'onglet ou d'URL.
- 📄 **Article épuré** : détection automatique du contenu principal via *Mozilla Readability* (sans publicités, bannières cookies ni menus).
- 🌐 **Page entière** : capture complète d'une page documentaire, d'un forum ou d'une fiche technique.
- 🎯 **Élément au choix** : pointez et cliquez directement sur un bloc, un tableau ou une section précise de la page.
- 🧹 **Gomme DOM** : supprimez visuellement les éléments parasites d'une page avant capture (`Échap` pour quitter).

### 2. Extracteur YouTube intégré (détection automatique)
Sur toute vidéo YouTube (`/watch`, `/shorts`, `/live`) :
- 📝 **Sous-titres / Transcription** : horodatages compacts `[MM:SS]` / `[HH:MM:SS]`, regroupement en paragraphes fluides de 30–45 s, en-tête avec vues/date/durée, repli à 3 niveaux (`movie_player` via `world: 'MAIN'`, HTML de la page, panneau natif Transcription YouTube).
- 💬 **Commentaires & Réponses** : tri actif affiché, badges (`📌 Épinglé`, `🎬 Créateur`, `❤️ Aimé`), compteur de réponses, option *Inclure les réponses* bornée par fil (`10`, `25` ou `Toutes`), auto-scroll par sentinelle (`50`, `100`, `250`, `500`, `Tous`) et bouton d'arrêt et d'export immédiat.
- 🎬 **Vidéo complète** : regroupe description, sous-titres et commentaires dans un seul document structuré.

### 3. Dossiers thématiques, Export multi-IA & Gestionnaire
- 📁 **Dossiers illimités** avec déduplication par `(url, sourceType)` et estimation en temps réel des mots/tokens.
- 🤖 **Modèles de consignes IA** : *Synthèse générale*, *Revue de presse*, *Recherche & Veille technique*, *Analyse de commentaires YouTube*, *Synthèse vidéo*, *Aucune consigne (contenu brut)*, ou consigne personnalisée.
- 📦 **Formats d'export** : presse-papier 1-clic (+ raccourcis vers Gemini, ChatGPT, Claude, NotebookLM, Perplexity), **Markdown (`.md`)**, **PDF direct (`.pdf`)** et **Aperçu & Impression haute fidélité** via le moteur natif Firefox (avec assainissement DOM strict à liste blanche).
- 🖥️ **Gestionnaire plein écran** (`options_ui`) : recherche/filtre, réordonnancement, téléchargement unitaire, édition des consignes par dossier et sauvegarde/restauration JSON.

---

## Prérequis & Outils

- **Firefox Desktop 140.0+** (requis pour `data_collection_permissions` ; `world: 'MAIN'` disponible depuis Firefox 128+).
- **Node.js** et **`web-ext`** (testé avec `web-ext 10.10.0`) pour la validation et le packaging.

---

## 🚀 Installation temporaire (`about:debugging`)

1. Clonez ou téléchargez ce dépôt :
   ```bash
   git clone https://github.com/Darkhaudel/web-to-ai-firefox.git
   ```
2. Ouvrez Firefox et accédez à `about:debugging#/runtime/this-firefox`.
3. Cliquez sur **Charger un module complémentaire temporaire…**.
4. Sélectionnez le fichier `manifest.json` dans le dossier `web-to-ai-firefox`.
5. Cliquez sur l'icône **Web to AI** dans la barre d'outils pour ouvrir le panneau latéral.

---

## 🛠️ Commandes de développement (`web-ext`)

Depuis la racine `W:\projects\perso\web-to-ai-firefox` :

```powershell
# Lancer une instance Firefox dédiée avec rechargement à chaud
web-ext run --source-dir .

# Vérifier la conformité manifeste, API et sécurité AMO
web-ext lint --source-dir .

# Construire le package .zip prêt pour soumission AMO (sans docs/fichiers dev)
web-ext build --source-dir . --artifacts-dir .\web-ext-artifacts --overwrite-dest --ignore-files "AGENTS.md" "AMO.md" "README.md" "docs" ".gitignore"
```

---

## ⚠️ Limites connues sous Firefox (MV3)

- **Firefox Desktop uniquement** : l'extension repose sur `sidebar_action`, qui n'est pas disponible sur Firefox pour Android.
- **Permissions hôtes MV3** : sous Firefox MV3, `<all_urls>` peut devoir être accordée ou réautorisée manuellement par l'utilisateur (*Paramètres des extensions → Permissions*) selon le contexte d'installation. Si une page refuse l'injection, un message d'erreur explicite s'affiche dans le panneau latéral.
- **Pages internes et protégées** : l'extraction et l'injection sont bloquées par Firefox sur `about:*`, `moz-extension:*`, `view-source:*`, `resource:*`, `javascript:*`, `data:*`, ainsi que sur certains domaines protégés de Mozilla (ex. `addons.mozilla.org`).
- **Avertissements `web-ext lint` connus (non bloquants)** :
  - `KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION` sur `manifest.json` : Firefox Desktop supporte `data_collection_permissions` dès la version `140.0` (Android dès `142.0`, hors périmètre car l'extension est Desktop uniquement).
  - 6 avertissements `UNSAFE_VAR_ASSIGNMENT` dans les bibliothèques tierces minifiées (`lib/readability.min.js` et `lib/jspdf.umd.min.js`), 0 erreur et 0 avertissement sur le code maison.

---

## 📁 Structure du projet

```text
web-to-ai-firefox/
├── manifest.json                 # Configuration Firefox MV3 (gecko id, sidebar_action, options_ui)
├── background/
│   └── service-worker.js         # Script de fond MV3 (toggle sidebar, init stockage, badge)
├── content/
│   ├── youtube-extractor.js      # Extracteur YouTube (commentaires, réponses & sous-titres)
│   ├── content-script.js         # Extracteur web (Readability, sélecteur & gomme DOM)
│   └── content-script.css        # Styles injectés (surlignage, bannières, toast)
├── lib/
│   ├── exporter.js               # Moteur d'export unifié, presets IA, tokens & PDF
│   ├── readability.min.js        # @mozilla/readability@0.5.0
│   ├── turndown.min.js           # TurndownService (HTML -> Markdown)
│   └── jspdf.umd.min.js          # jsPDF v2.5.1 (génération PDF locale)
├── popup/
│   ├── popup.html                # Panneau latéral principal + panneau YouTube
│   ├── popup.css                 # Styles du panneau latéral
│   └── popup.js                  # Logique de capture, dossiers & sonde YouTube (world: 'MAIN')
├── manager/
│   ├── manager.html              # Gestionnaire plein écran (options_ui)
│   ├── manager.css               # Styles du tableau de bord
│   └── manager.js                # Organisation, recherche, aperçu & sauvegardes JSON
├── print/
│   ├── print.html                # Vue d'impression & PDF haute fidélité
│   ├── print.css                 # Styles @media print (articles, YouTube, dossiers)
│   └── print.js                  # Rendu DOM sécurisé (liste blanche) & impression Firefox
├── icons/                        # Icônes PNG (16, 32, 48, 128 px)
├── docs/
│   └── CONTRACTS.md              # Contrats techniques agent-first
├── AGENTS.md                     # Cadrage projet (Niveau 3)
├── AMO.md                        # Fiche addons.mozilla.org & justification des permissions
└── README.md                     # Documentation utilisateur & développeur
```

---

## 🔒 Confidentialité

- **100 % local** : toutes les captures, dossiers et préférences sont stockés exclusivement dans `browser.storage.local`.
- **Aucune collecte de données ni télémétrie** : déclaré explicitement via `browser_specific_settings.gecko.data_collection_permissions.required: ["none"]`.
- **Zéro CDN ou service externe** : toutes les bibliothèques sont embarquées localement dans `lib/`.
