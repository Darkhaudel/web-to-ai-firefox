/**
 * Web to AI - Background Script (Firefox MV3 Event Page, v1.2.3)
 * Manages Firefox sidebarAction toggle, storage initialization, badge count, and cross-tab messaging.
 */

const api = globalThis.browser ?? globalThis.chrome;

const DEFAULT_SETTINGS = {
  paperFormat: 'A4',
  orientation: 'portrait',
  fontSize: '16px',
  promptPreset: 'general',
  customPrompt: 'Analyse les sources ci-jointes et rédige une synthèse claire, structurée et fidèle aux documents, en dégageant les points clés, les faits importants et les conclusions.',
  preferredAi: 'gemini',
  ytMaxComments: 100,
  ytIncludeReplies: true,
  ytMaxRepliesPerThread: 10,
  ytIncludeTimestamps: true
};

// Keep handler strictly synchronous to preserve Firefox user gesture requirement
if (api.action && api.action.onClicked) {
  api.action.onClicked.addListener(() => {
    if (api.sidebarAction && typeof api.sidebarAction.toggle === 'function') {
      api.sidebarAction.toggle();
    } else if (api.sidebarAction && typeof api.sidebarAction.open === 'function') {
      api.sidebarAction.open();
    }
  });
}

// Initialize defaults on extension install or update (without overwriting user data)
api.runtime.onInstalled.addListener(async () => {
  try {
    const data = await api.storage.local.get(['folders', 'activeFolderId', 'settings']);

    const updates = {};
    if (!data.folders || data.folders.length === 0) {
      updates.folders = [
        {
          id: 'default',
          name: 'Mon Dossier',
          description: 'Dossier principal pour collecter vos sources web et YouTube à livrer à votre IA',
          createdAt: new Date().toISOString(),
          articles: []
        }
      ];
      updates.activeFolderId = 'default';
    }

    if (!data.settings) {
      updates.settings = DEFAULT_SETTINGS;
    } else {
      updates.settings = { ...DEFAULT_SETTINGS, ...data.settings };
    }

    if (Object.keys(updates).length > 0) {
      await api.storage.local.set(updates);
    }

    await updateBadge();
  } catch (err) {
    console.warn('[Web2AI Background] Install error:', err);
  }
});

// Keep badge synced when Firefox restarts
if (api.runtime.onStartup) {
  api.runtime.onStartup.addListener(() => {
    updateBadge();
  });
}

// Update badge with number of sources in active folder
async function updateBadge() {
  try {
    const { folders = [], activeFolderId = 'default' } = await api.storage.local.get(['folders', 'activeFolderId']);
    const activeFolder = folders.find(f => f.id === activeFolderId) || folders[0];
    const count = activeFolder ? (activeFolder.articles?.length || 0) : 0;

    if (api.action && api.action.setBadgeText) {
      await api.action.setBadgeText({ text: count > 0 ? String(count) : '' });
      await api.action.setBadgeBackgroundColor({ color: '#4f46e5' });
    }
  } catch (err) {
    console.warn('[Web2AI Background] Error updating badge:', err);
  }
}

// Keep badge synced in real time
api.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && (changes.folders || changes.activeFolderId)) {
    updateBadge();
  }
});

// General runtime message listener
api.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!request || typeof request !== 'object') {
    return false;
  }

  if (request.action === 'update_badge') {
    (async () => {
      try {
        await updateBadge();
        sendResponse({ success: true });
      } catch (err) {
        sendResponse({ success: false, error: err?.message || 'Erreur de mise à jour du badge' });
      }
    })();
    return true;
  }

  if (request.action === 'open_print_view') {
    if (request.url) {
      Promise.resolve(api.tabs.create({ url: request.url })).catch(() => {});
    }
    sendResponse({ success: true });
    return false;
  }

  return false;
});
