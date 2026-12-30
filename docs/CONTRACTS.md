# Contrats techniques — `web-to-ai-firefox` (v1.2.3)

Documentation technique « agent-first » servant de source unique de vérité pour le portage Firefox MV3 de **Web to AI** (issu de `W:\projects\perso\web-to-ai`, commit `93aba9f`).

---

## 1. Architecture & carte des modules

```mermaid
flowchart LR
  BG["background/service-worker.js<br/>(Event Page MV3)"] -->|sidebarAction.toggle| SB["popup/popup.js<br/>(sidebar_action)"]
  BG <-->|storage.local & badge| ST[("browser.storage.local")]
  SB <-->|storage.local| ST
  SB -->|tabs.sendMessage / scripting.executeScript| CS["content/content-script.js<br/>+ youtube-extractor.js"]
  SB -->|scripting.executeScript world:'MAIN'| YT["Contexte page YouTube<br/>(movie_player / ytInitialPlayerResponse)"]
  CS -->|lastExtractedElement / progress| ST
  CS -->|youtube_extraction_progress| SB
  SB -->|tabs.create| MG["manager/manager.js<br/>(options_ui)"]
  SB -->|printPayload + tabs.create| PR["print/print.js<br/>(sanitiseur DOM + impression)"]
  MG <-->|storage.local| ST
  MG -->|printPayload + tabs.create| PR
  PR -->|lecture printPayload| ST
```

| Fichier | Rôle | Contexte d'exécution |
| :--- | :--- | :--- |
| `manifest.json` | Déclaration Firefox MV3, permissions, `sidebar_action`, `options_ui`, `browser_specific_settings.gecko` | Navigateur |
| `background/service-worker.js` | Bascule synchrone `sidebarAction.toggle()`, init par défaut du stockage (`onInstalled`), synchro badge (`onStartup` + `storage.onChanged`), routage `update_badge` / `open_print_view` | Event Page MV3 |
| `content/content-script.js` | Extraction d'article (Readability + heuristique), page entière, convertisseur HTML→MD (Turndown + fallback `DOMParser`), sélecteur d'élément, gomme DOM, listener `runtime.onMessage` | Content script (`document_idle` + injection dynamique) |
| `content/youtube-extractor.js` | Métadonnées vidéo (dont durée), sous-titres (cascade 3 niveaux, regroupement 30–45 s), commentaires (sentinelle, tri, badges, réponses bornées), vidéo complète, bannière de progression | Content script (`window.__web2iaYouTube`) |
| `content/content-script.css` | Styles de surlignage sélecteur/gomme, bannières de contrôle et toasts dans la page | Content script |
| `lib/exporter.js` | Utilitaires partagés (`window.Web2AIExporter`) : types de sources, presets IA, plateformes IA, estimation tokens, Markdown unifié, téléchargement fichier, génération PDF directe (`jsPDF`) | Sidebar, Manager, Print |
| `popup/popup.{html,css,js}` | Interface du panneau latéral (`sidebar_action`) : capture réactive web/YouTube, sonde `world: 'MAIN'`, gestion rapide des dossiers, options, exports | Page d'extension (sidebar) |
| `manager/manager.{html,css,js}` | Gestionnaire plein écran (`options_ui`, `open_in_tab: true`) : CRUD dossiers, filtre/recherche, réordonnancement, consigne par dossier, sauvegarde/restauration JSON | Onglet d'extension |
| `print/print.{html,css,js}` | Aperçu d'impression & export PDF natif Firefox ; construction DOM sans `innerHTML` + sanitiseur à liste blanche pour `item.html` | Onglet d'extension |

---

## 2. Inventaire des bibliothèques embarquées (`lib/`)

| Fichier | Bibliothèque / Version | Taille | SHA-256 | Rôle | Statut `web-ext lint` |
| :--- | :--- | ---: | :--- | :--- | :--- |
| `lib/readability.min.js` | `@mozilla/readability@0.5.0` (en-tête jsDelivr) | 32 475 o | `0d4998f138d1b21ab4f00149a52742385aab50ddf24f68210ff3569d383f41c0` | Extraction d'article principal | 0 erreur, 2 warnings `UNSAFE_VAR_ASSIGNMENT` (`innerHTML`, ligne 7) |
| `lib/turndown.min.js` | `TurndownService` (version non présente dans l'en-tête minifié) | 10 646 o | `08923d94bf8d046e2b771acb399eb37a52e873fb3a15c3fbdb8b4d2df0155515` | Conversion HTML → Markdown | 0 erreur, 0 warning |
| `lib/jspdf.umd.min.js` | `jsPDF` **2.5.1** | 364 861 o | `8b24adad5a45662aa40daf98be05855d89b8a23d0cc757d6530ba3edd682efc5` | Génération PDF directe locale | 0 erreur, 4 warnings `UNSAFE_VAR_ASSIGNMENT` (3× `document.write` ligne 86, 1× `innerHTML` ligne 134) |

---

## 3. Différences Chrome (`web-to-ai`) vs Firefox (`web-to-ai-firefox`)

| Aspect | Chrome MV3 (`web-to-ai`) | Firefox MV3 (`web-to-ai-firefox`) |
| :--- | :--- | :--- |
| Espace de noms API | `chrome.*` | `const api = globalThis.browser ?? globalThis.chrome;` |
| Panneau latéral | Permission `"sidePanel"` + `"side_panel"` + `chrome.sidePanel.setPanelBehavior` | `"sidebar_action"` (`open_at_install: false`) + `api.sidebarAction.toggle()` synchrone dans `api.action.onClicked` |
| Script de fond | `"background": { "service_worker": "..." }` | `"background": { "scripts": ["background/service-worker.js"] }` + `runtime.onStartup` |
| Page d'options | `"options_page": "manager/manager.html"` | `"options_ui": { "page": "manager/manager.html", "open_in_tab": true }` |
| `web_accessible_resources` | Présent (`lib/*`, `icons/*`, `print/*`, `manager/*`) | **Retiré** (non requis, réduit la surface d'exposition) |
| `browser_specific_settings` | Absent | `gecko.id = "web-to-ai@darkhaudel.dev"`, `strict_min_version = "140.0"`, `data_collection_permissions.required = ["none"]` |
| Callbacks `storage.local.set` | Callbacks utilisés à 3 endroits | **100 % Promise / `async-await`** |
| Rejets `sendMessage` | Non attrapés sur fire-and-forget | `Promise.resolve(...).catch(() => {})` |
| Schémas d'URL internes bloqués | `chrome:`, `edge:`, `about:`, `chrome-extension:` | Ajout de `moz-extension:`, `view-source:`, `resource:`, `javascript:`, `data:` + erreur claire si `ensureContentScriptInjected()` échoue |
| Sécurité DOM (`innerHTML`) | 12 warnings `UNSAFE_VAR_ASSIGNMENT` dans le code maison | **0 warning** dans tout le code maison (`createElement`, `textContent`, `replaceChildren`, `DOMParser` + sanitiseur à liste blanche dans `print/print.js`) |
| Libellés UI | Mentions « Chrome » dans `popup.html` et `print.html` | Mentions adaptées à « Firefox » |
| Cible Android | N/A | **Desktop uniquement** (pas de `gecko_android` car `sidebar_action` n'existe pas sur Android) |

---

## 4. Schémas `browser.storage.local`

Toutes les clés résident dans l'espace `local` uniquement.

### `folders` (`Array<Folder>`)
```json
[
  {
    "id": "default",
    "name": "Mon Dossier",
    "description": "Dossier principal pour collecter vos sources web et YouTube à livrer à votre IA",
    "createdAt": "2026-12-25T18:45:00.000Z",
    "customPrompt": "Optionnel : surcharge la consigne globale pour ce dossier",
    "articles": [
      {
        "id": "src_1766688300000",
        "sourceType": "article",
        "title": "Titre de la source",
        "author": "Auteur ou chaîne",
        "publishedTime": "2026-12-25",
        "siteName": "exemple.fr",
        "url": "https://exemple.fr/article",
        "excerpt": "Extrait court...",
        "wordCount": 850,
        "readingTime": 5,
        "html": "<p>Contenu HTML extrait...</p>",
        "markdown": "# Titre de la source\n\n...",
        "markdownBody": "Corps Markdown...",
        "textContent": "Texte brut...",
        "capturedAt": "2026-12-25T18:45:00.000Z"
      }
    ]
  }
]
```
Valeurs valides pour `sourceType` : `article`, `fullpage`, `element`, `youtube-subtitles`, `youtube-comments`, `youtube-full`.
Clé de déduplication dans un dossier : `(url, sourceType || 'article')`.

### `activeFolderId` (`string`)
Identifiant du dossier actif (défaut : `'default'`).

### `settings` (`object`)
```json
{
  "paperFormat": "A4",
  "orientation": "portrait",
  "fontSize": "16px",
  "promptPreset": "general",
  "customPrompt": "Analyse les sources ci-jointes et rédige une synthèse claire, structurée et fidèle aux documents, en dégageant les points clés, les faits importants et les conclusions.",
  "preferredAi": "gemini",
  "ytMaxComments": 100,
  "ytIncludeReplies": true,
  "ytMaxRepliesPerThread": 10,
  "ytIncludeTimestamps": true
}
```

### `lastExtractedElement` (`SourceItem | absent`)
Tampon éphémère écrit par le sélecteur d'élément ou les extractions YouTube longues ; lu et immédiatement supprimé par `popup/popup.js`.

### `printPayload` (`object`)
```json
{
  "type": "article",
  "article": { "...SourceItem" },
  "folder": { "...Folder" },
  "settings": { "...Settings" }
}
```
Utilisé pour transmettre les données de `popup.js` ou `manager.js` vers l'onglet `print/print.html`. (`type` : `'article'` | `'dossier'`).

---

## 5. Protocole de messages (`api.runtime` / `api.tabs`)

### Vers `background/service-worker.js` (`runtime.onMessage`)
| `action` | Requête | Réponse | Async (`return true`) |
| :--- | :--- | :--- | :--- |
| `update_badge` | `{ action: 'update_badge' }` | `{ success: true }` ou `{ success: false, error }` | Oui |
| `open_print_view` | `{ action: 'open_print_view', url }` | `{ success: true }` | Non (`false`) |

### Vers `content/content-script.js` (`tabs.sendMessage`)
| `action` | Requête | Réponse | Async (`return true`) |
| :--- | :--- | :--- | :--- |
| `ping` | `{ action: 'ping' }` | `{ ok: true }` | Non |
| `get_page_context` | `{ action: 'get_page_context', playerDetails }` | `{ success, isYouTube, ytInfo }` | Non |
| `extract_article` | `{ action: 'extract_article' }` | `{ success, data }` / `{ success: false, error }` | Non |
| `extract_full_page` | `{ action: 'extract_full_page' }` | `{ success, data }` / `{ success: false, error }` | Non |
| `extract_youtube_subtitles` | `{ action: 'extract_youtube_subtitles', options }` | `{ success, data }` / `{ success: false, error, noSubtitles }` | Oui |
| `extract_youtube_comments` | `{ action: 'extract_youtube_comments', options }` | `{ success, data }` / `{ success: false, error }` | Oui |
| `extract_youtube_full` | `{ action: 'extract_youtube_full', options }` | `{ success, data }` / `{ success: false, error }` | Oui |
| `abort_youtube_extraction` | `{ action: 'abort_youtube_extraction' }` | `{ success: true }` | Non |
| `start_element_picker` | `{ action: 'start_element_picker' }` | `{ success: true }` | Non |
| `start_element_remover` | `{ action: 'start_element_remover' }` | `{ success: true }` | Non |
| `show_toast` | `{ action: 'show_toast', message, icon }` | `{ success: true }` | Non |

### Vers `popup/popup.js` (`runtime.onMessage`)
| `action` | Charge utile | Effet |
| :--- | :--- | :--- |
| `youtube_extraction_progress` | `{ action, phase, current, total, message }` | Met à jour `cardLoadingText` dans la sidebar pendant le chargement |

---

## 6. Sonde YouTube `world: 'MAIN'` & Sécurité `print/print.js`

- **Sonde YouTube** (`popup/popup.js` → `probeYouTubeMainWorld`) : utilise `api.scripting.executeScript({ target: { tabId }, world: 'MAIN', args: [fetchLangVssId], func })` pour lire `movie_player.getPlayerResponse()` ou `window.ytInitialPlayerResponse` (supporté depuis Firefox 128+, cible manifeste 140+).
- **Sanitiseur DOM `print/print.js`** : parse `item.html` via `DOMParser('text/html')`, conserve uniquement une liste blanche de balises sémantiques et d'attributs sûrs (`class`, `title`, `alt`, `colspan`, `rowspan`, `scope`, `start`, `datetime`, `lang`, `dir`, `width`/`height` numériques sur `<img>`), restreint `href` à `http:`/`https:`/`mailto:` (avec `target="_blank" rel="noopener noreferrer"`) et `src` à `http:`/`https:`, supprime intégralement `script`, `style`, `iframe`, `object`, `embed`, `form`, `svg`, `math`, `template`, `on*`, `style`, `srcdoc` et URL `javascript:`/`data:`.

---

## 7. Checklist pré-livraison

- [ ] Numéro de version cohérent dans `manifest.json`, `README.md`, `AGENTS.md`, `AMO.md` et `docs/CONTRACTS.md`.
- [ ] `node --check` réussi sur les 7 fichiers JS maison.
- [ ] `web-ext lint --source-dir .` : **0 erreur**, **0 warning sur les fichiers JS maison**. Seuls les 7 warnings attendus (`KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION` sur `manifest.json` + 2 dans `lib/readability.min.js` + 4 dans `lib/jspdf.umd.min.js`).
- [ ] `web-ext build` génère un `.zip` propre sans `.git`, `docs/`, `README.md`, `AGENTS.md`, `AMO.md` ni `.gitignore`.
- [ ] Aucune modification dans `W:\projects\perso\web-to-ai`.
- [ ] Recette manuelle Firefox effectuée (voir checklist fournie en livraison).
