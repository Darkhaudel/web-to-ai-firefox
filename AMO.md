# Fiche addons.mozilla.org (AMO) — Web to AI

## Informations générales
- **Nom de l'extension :** Web to AI - Extracteur Web & YouTube pour IA
- **Nom court :** Web to AI
- **ID Gecko (`browser_specific_settings.gecko.id`) :** `web-to-ai@darkhaudel.dev`
- **Version :** `1.2.3`
- **Plateforme cible :** **Firefox Desktop uniquement** (`strict_min_version: "140.0"` ; `gecko_android` volontairement omis car l'extension repose sur `sidebar_action`)
- **Catégorie AMO :** Productivité / Outils de recherche
- **Langue par défaut :** Français (`fr`)
- **Dépôt source :** https://github.com/Darkhaudel/web-to-ai-firefox

---

## Résumé court (max 250 caractères)
Extrayez proprement articles web, pages entières, sous-titres et commentaires YouTube en Markdown ou PDF, regroupez-les en dossiers thématiques et préparez vos fichiers pour n'importe quelle IA. 100 % local, aucune collecte de données.

---

## Description détaillée
Préparez des sources propres et structurées pour n'importe quelle IA (Gemini, ChatGPT, Claude, NotebookLM, Perplexity…), sans bruit visuel et sans que l'IA ne se perde dans des recherches parasites.

### Fonctionnalités clés
1. **Panneau latéral natif Firefox (`sidebar_action`)**
   - S'ouvre d'un clic sur l'icône de barre d'outils sans masquer la page consultée et suit automatiquement le changement d'onglet ou de vidéo.
2. **Extraction Web polyvalente**
   - Mode **Article épuré** (*Mozilla Readability*) : supprime publicités, menus et bannières parasites.
   - Mode **Page entière** : capture complète d'une page documentaire ou technique.
   - **Sélecteur d'élément** et **Gomme DOM** pour cibler ou nettoyer la page avant capture.
3. **Extracteur YouTube dédié**
   - **Sous-titres / Transcriptions** : choix de la langue, horodatages compacts `[MM:SS]` / `[HH:MM:SS]`, regroupement en paragraphes fluides et repli automatique sur la transcription native YouTube.
   - **Commentaires & Réponses** : mode instantané ou chargement automatique robuste (50 à 500 ou tous) avec badges (`Épinglé`, `Créateur`, `Aimé`), réponses bornées par fil et bouton d'arrêt à tout moment.
   - **Mode Vidéo complète** : regroupe description, sous-titres et commentaires dans un seul document.
4. **Dossiers thématiques, Export multi-IA & Gestionnaire**
   - Dossiers illimités avec estimation du nombre de mots et de tokens.
   - Modèles de consignes IA prêts à l'emploi (ou mode brut sans consigne).
   - Export 1-clic vers le presse-papier, **Markdown (.md)**, **PDF direct (.pdf)** ou **Aperçu & Impression haute fidélité** via Firefox.
   - Gestionnaire plein écran avec recherche, réordonnancement et sauvegarde/restauration JSON.

---

## Déclaration de collecte de données (`data_collection_permissions`)
```json
"data_collection_permissions": {
  "required": ["none"]
}
```
- **100 % local** : toutes les captures, dossiers et préférences restent exclusivement dans `browser.storage.local` sur la machine de l'utilisateur.
- **Aucune télémétrie, aucun suivi, aucun serveur externe, aucun CDN.**
- Aucune donnée n'est transmise hors du navigateur. (Les boutons de raccourci vers Gemini, ChatGPT, Claude, NotebookLM et Perplexity ne font qu'ouvrir l'URL officielle de la plateforme dans un nouvel onglet à la demande explicite de l'utilisateur.)

---

## Justification des permissions (Manifest V3)

| Permission | Justification |
| :--- | :--- |
| `activeTab` | Analyse et extrait le contenu de l'onglet actif à la demande de l'utilisateur. |
| `storage` | Stocke localement (`browser.storage.local`) les dossiers, sources extraites, préférences utilisateur et le tampon d'impression (`printPayload`). |
| `tabs` | Identifie l'onglet actif (mise à jour réactive du panneau latéral) et ouvre les vues internes (`print/print.html`, `manager/manager.html`) ou la plateforme IA choisie par l'utilisateur. |
| `scripting` | Injecte dynamiquement les scripts/CSS d'extraction si nécessaire et lit en lecture seule les métadonnées/pistes de sous-titres du lecteur YouTube via `world: 'MAIN'`. |
| `host_permissions: <all_urls>` | Permet l'extraction d'articles, de pages web et de vidéos YouTube depuis n'importe quel site consulté par l'utilisateur (et la requête `fetch` de sous-titres avec credentials sur YouTube). |

---

## Notes aux réviseurs AMO

1. **Cible Firefox Desktop uniquement & warning `KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION`** :
   - L'extension utilise `sidebar_action` et est destinée uniquement à **Firefox Desktop**. Elle n'inclut pas `gecko_android`.
   - `strict_min_version` est fixé à `"140.0"` (version à laquelle Firefox Desktop a introduit `data_collection_permissions`). L'avertissement `KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION` signalé par `addons-linter` concerne uniquement Firefox pour Android (version 142+), hors périmètre.

2. **Code source & bibliothèques tierces embarquées** :
   - Tout le code de l'extension (`background/`, `content/`, `lib/exporter.js`, `popup/`, `manager/`, `print/`) est en JavaScript lisible non minifié, **sans bundler** et avec **0 avertissement `addons-linter`** (aucune assignation `innerHTML`, `outerHTML`, `insertAdjacentHTML` ni `document.write` ; assainissement DOM strict à liste blanche dans `print/print.js`).
   - Les 3 fichiers minifiés dans `lib/` sont des bibliothèques open-source standard inchangées (hors ajout de l'export global sur `window`/`globalThis` pour `readability.min.js` et `turndown.min.js`) :
     - `lib/readability.min.js` : `@mozilla/readability@0.5.0` (2 warnings `UNSAFE_VAR_ASSIGNMENT` connus, non bloquants). SHA-256 : `0d4998f138d1b21ab4f00149a52742385aab50ddf24f68210ff3569d383f41c0`.
     - `lib/turndown.min.js` : `TurndownService` (0 warning). SHA-256 : `08923d94bf8d046e2b771acb399eb37a52e873fb3a15c3fbdb8b4d2df0155515`.
     - `lib/jspdf.umd.min.js` : `jsPDF v2.5.1` (4 warnings `UNSAFE_VAR_ASSIGNMENT` connus, non bloquants). SHA-256 : `8b24adad5a45662aa40daf98be05855d89b8a23d0cc757d6530ba3edd682efc5`.

3. **Absence de `web_accessible_resources`** :
   - Aucune ressource de l'extension n'est exposée aux pages web tierces.
