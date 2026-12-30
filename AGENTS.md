# AGENTS.md — `web-to-ai-firefox` (Niveau 3)

Ce fichier complète le chapeau global `workspace-core` sans le répéter.

## Périmètre & identité du projet
- **Projet** : Extension **Web to AI** portée vers **Firefox Desktop (Manifest V3, `strict_min_version: "140.0"`)**.
- **ID Gecko** : `web-to-ai@darkhaudel.dev`.
- **Version courante** : `1.2.3`.
- **Dépôt distant** : `https://github.com/Darkhaudel/web-to-ai-firefox.git` (branche `main`).
- **Projet voisin (lecture seule stricte)** : `W:\projects\perso\web-to-ai` (version Chrome v1.2.3, commit `93aba9f`). Ne **jamais** le modifier depuis ce dépôt.

## Choix techniques locaux
- **JavaScript Vanilla (sans bundler ni étape de compilation)**, directement exécutable par Firefox MV3.
- **Compatibilité API** : `const api = globalThis.browser ?? globalThis.chrome;` dans les 6 scripts runtime.
- **Surface UI** : panneau latéral natif Firefox (`sidebar_action`), ouverture synchrone dans `action.onClicked` via `sidebarAction.toggle()` pour préserver le *user gesture*.
- **Script de fond** : `background.scripts: ["background/service-worker.js"]` (Event Page MV3).
- **Sécurité DOM / AMO** :
  - Zéro `innerHTML`, `outerHTML`, `insertAdjacentHTML` ou `document.write` dans le code maison (`.replaceChildren()`, `createElement`, `textContent`, `DOMParser`).
  - Assainissement DOM strict à liste blanche dans `print/print.js` pour l'affichage du HTML extrait.
  - Pas de `web_accessible_resources` (inutile : aucune ressource chargée depuis le contexte page).
- **Dépendances embarquées** : `lib/readability.min.js`, `lib/turndown.min.js`, `lib/jspdf.umd.min.js` (voir inventaire exact et SHA-256 dans `docs/CONTRACTS.md`).
- **Vie privée** : `browser_specific_settings.gecko.data_collection_permissions.required: ["none"]` (100 % local, zéro télémétrie, zéro CDN).

## Contraintes spécifiques
- **Firefox Desktop uniquement** : ne pas ajouter `gecko_android` tant que l'extension dépend de `sidebar_action`. Le warning linter `KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION` est attendu et documenté.
- **Callbacks interdits** sur `api.storage.local.set` : utiliser `async/await` ou des promesses.
- **Messages fire-and-forget** : toujours attacher `.catch(() => {})` via `Promise.resolve(...)` pour éviter les rejets non gérés lorsque le panneau latéral est fermé.
- **Validation** : exécuter `node --check`, `web-ext lint` (0 erreur, 0 warning first-party JS) et `web-ext build` après chaque évolution.

## État des phases
- [x] **Phase 1 — Socle & migration** : copie depuis `web-to-ai` (`93aba9f`), `.gitignore` Firefox, `manifest.json` MV3 (`sidebar_action`, `background.scripts`, `options_ui`, `gecko`, `data_collection_permissions: ["none"]`, retrait de `sidePanel` et `web_accessible_resources`).
- [x] **Phase 2 — Adaptation des API navigateur** : `api = globalThis.browser ?? globalThis.chrome`, `sidebarAction.toggle()` synchrone, `onStartup`, promesses/async-await, filtre d'URL internes Firefox, libellés UI Firefox.
- [x] **Phase 3 — Sécurité & conformité AMO** : suppression de toutes les assignations `innerHTML` du code maison, sanitiseur DOM à liste blanche dans `print/print.js`, `DOMParser` pour le décodage d'entités et le parsing HTML.
- [x] **Phase 4 — Documentation, lint & build** : `README.md`, `AGENTS.md`, `docs/CONTRACTS.md`, `AMO.md`, `node --check`, `web-ext lint` et `web-ext build`.

## Liens documentaires
- Contrats techniques (agent-first) : [`docs/CONTRACTS.md`](docs/CONTRACTS.md)
- Guide utilisateur & commandes : [`README.md`](README.md)
- Fiche AMO & justifications : [`AMO.md`](AMO.md)
