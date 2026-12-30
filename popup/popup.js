/**
 * Web to AI - Sidebar Script (Firefox MV3, v1.2.3)
 * Reactive Firefox sidebar for web & YouTube extraction, folder management, and multi-AI export.
 */

document.addEventListener('DOMContentLoaded', async () => {
  const api = globalThis.browser ?? globalThis.chrome;
  const Exporter = window.Web2AIExporter;

  const RESTRICTED_URL_RE = /^(chrome|edge|about|chrome-extension|moz-extension|view-source|resource|javascript|data):/i;
  const RESTRICTED_PAGE_MSG = "Impossible d'accéder à cette page (page protégée Firefox ou permission hôte non accordée).";

  // State
  let currentArticleData = null;
  let currentMode = 'article'; // 'article' | 'fullpage' | 'element' | 'youtube-subtitles' | 'youtube-comments' | 'youtube-full'
  let isYouTubePage = false;
  let isExtracting = false;
  let lastAnalyzedUrl = '';
  let ytContext = null;
  let ytMainWorldData = null;
  let folders = [];
  let activeFolderId = 'default';
  let settings = { ...Exporter.DEFAULT_SETTINGS };
  let toastTimer = null;
  let navDebounceTimer = null;

  // DOM Elements
  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabContents = document.querySelectorAll('.tab-content');
  const badgeFolderCount = document.getElementById('badge-folder-count');
  const selectActiveFolder = document.getElementById('select-active-folder');
  const btnQuickNewFolder = document.getElementById('btn-quick-new-folder');
  const btnRefreshPage = document.getElementById('btn-refresh-page');

  const inlineNewFolderBar = document.getElementById('inline-new-folder-bar');
  const inputNewFolderName = document.getElementById('input-new-folder-name');
  const btnConfirmNewFolder = document.getElementById('btn-confirm-new-folder');
  const btnCancelNewFolder = document.getElementById('btn-cancel-new-folder');

  const cardLoading = document.getElementById('card-loading');
  const cardLoadingText = document.getElementById('card-loading-text');
  const cardError = document.getElementById('card-error');
  const cardErrorText = document.getElementById('card-error-text');
  const btnRetryExtract = document.getElementById('btn-retry-extract');
  const cardContent = document.getElementById('card-content');

  const previewType = document.getElementById('preview-type');
  const previewSite = document.getElementById('preview-site');
  const previewWords = document.getElementById('preview-words');
  const previewDate = document.getElementById('preview-date');
  const previewTitle = document.getElementById('preview-title');
  const previewExcerpt = document.getElementById('preview-excerpt');

  // YouTube DOM Elements
  const youtubeModePanel = document.getElementById('youtube-mode-panel');
  const ytContextInfo = document.getElementById('yt-context-info');
  const btnModeYtSubtitles = document.getElementById('btn-mode-yt-subtitles');
  const btnModeYtComments = document.getElementById('btn-mode-yt-comments');
  const btnModeYtFull = document.getElementById('btn-mode-yt-full');
  const ytSubtitlesOptions = document.getElementById('yt-subtitles-options');
  const ytCommentsOptions = document.getElementById('yt-comments-options');
  const selectYtLang = document.getElementById('select-yt-lang');
  const chkYtTimestamps = document.getElementById('chk-yt-timestamps');
  const selectYtMaxComments = document.getElementById('select-yt-max-comments');
  const chkYtReplies = document.getElementById('chk-yt-replies');
  const selectYtRepliesPerThread = document.getElementById('select-yt-replies-per-thread');
  const btnYtRunExtract = document.getElementById('btn-yt-run-extract');
  const btnYtAbort = document.getElementById('btn-yt-abort');
  const ytFallbackModesSlot = document.getElementById('yt-fallback-modes-slot');

  // Standard Web Modes
  const standardModesWrapper = document.getElementById('standard-modes-wrapper');
  const standardModesGrid = document.getElementById('standard-modes-grid');
  const btnModeArticle = document.getElementById('btn-mode-article');
  const btnModeFullpage = document.getElementById('btn-mode-fullpage');
  const btnModeElement = document.getElementById('btn-mode-element');
  const btnCleanElements = document.getElementById('btn-clean-elements');

  // Primary & Direct Actions
  const btnAddToFolder = document.getElementById('btn-add-to-folder');
  const btnAddToFolderLabel = document.getElementById('btn-add-to-folder-label');
  const btnDownloadMd = document.getElementById('btn-download-md');
  const btnDownloadPdf = document.getElementById('btn-download-pdf');
  const btnCopyAi = document.getElementById('btn-copy-ai');
  const btnPrintView = document.getElementById('btn-print-view');

  // Dossier Tab Elements
  const dossierCurrentTitle = document.getElementById('dossier-current-title');
  const dossierStats = document.getElementById('dossier-stats');
  const articlesListContainer = document.getElementById('articles-list-container');
  const articlesEmptyState = document.getElementById('articles-empty-state');
  const btnNewFolderDossier = document.getElementById('btn-new-folder-dossier');
  const btnDeleteFolder = document.getElementById('btn-delete-folder');
  const inlineDeleteFolderBar = document.getElementById('inline-delete-folder-bar');
  const inlineDeleteFolderMsg = document.getElementById('inline-delete-folder-msg');
  const btnConfirmDeleteFolder = document.getElementById('btn-confirm-delete-folder');
  const btnCancelDeleteFolder = document.getElementById('btn-cancel-delete-folder');

  const btnCopyUnifiedAi = document.getElementById('btn-copy-unified-ai');
  const btnExportUnifiedMd = document.getElementById('btn-export-unified-md');
  const btnExportUnifiedPdf = document.getElementById('btn-export-unified-pdf');
  const aiLaunchBar = document.getElementById('ai-launch-bar');
  const btnOpenManager = document.getElementById('btn-open-manager');
  const btnOpenFullManager = document.getElementById('btn-open-full-manager');

  // Settings Elements
  const selectPromptPreset = document.getElementById('select-prompt-preset');
  const inputCustomPrompt = document.getElementById('input-custom-prompt');
  const selectPreferredAi = document.getElementById('select-preferred-ai');
  const selectPaperFormat = document.getElementById('select-paper-format');
  const orientationBtns = document.querySelectorAll('#orientation-control .segment-btn');
  const selectFontSize = document.getElementById('select-font-size');
  const selectDefaultYtComments = document.getElementById('select-default-yt-comments');
  const selectDefaultYtRepliesPerThread = document.getElementById('select-default-yt-replies-per-thread');
  const btnSaveSettings = document.getElementById('btn-save-settings');

  // Toast
  const popupToast = document.getElementById('popup-toast');
  const toastIcon = document.getElementById('toast-icon');
  const toastMsg = document.getElementById('toast-msg');

  function showToast(message, icon = '✓') {
    toastIcon.textContent = icon;
    toastMsg.textContent = message;
    popupToast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      popupToast.classList.add('hidden');
    }, 2800);
  }

  function showCardLoading(message = 'Analyse de la page...') {
    cardLoadingText.textContent = message;
    cardLoading.classList.remove('hidden');
    cardError.classList.add('hidden');
    cardContent.classList.add('hidden');
  }

  function showCardError(message) {
    cardErrorText.textContent = message;
    cardLoading.classList.add('hidden');
    cardError.classList.remove('hidden');
    cardContent.classList.add('hidden');
  }

  function renderArticlePreview(data) {
    cardLoading.classList.add('hidden');
    cardError.classList.add('hidden');
    cardContent.classList.remove('hidden');

    const typeMeta = Exporter.getSourceTypeMeta(data.sourceType);
    previewType.textContent = `${typeMeta.icon} ${typeMeta.label}`;
    previewType.className = `badge-type ${typeMeta.badgeClass}`;

    previewSite.textContent = data.siteName || 'Web';
    const tokens = Exporter.estimateTokens(data.wordCount || 0);
    previewWords.textContent = `~${Exporter.formatNumber(data.wordCount || 0)} mots • ${Exporter.formatTokens(tokens)}`;
    previewDate.textContent = data.publishedTime || '';
    previewTitle.textContent = data.title || 'Sans titre';
    previewExcerpt.textContent = data.excerpt || (data.textContent ? data.textContent.slice(0, 140) + '...' : '');

    updateAddButtonState();
  }

  function getActiveFolder() {
    return folders.find(f => f.id === activeFolderId) || folders[0];
  }

  function isItemInActiveFolder(item) {
    if (!item) return false;
    const folder = getActiveFolder();
    if (!folder || !folder.articles) return false;
    const itemType = item.sourceType || 'article';
    return folder.articles.some(a => a.url === item.url && (a.sourceType || 'article') === itemType);
  }

  function updateAddButtonState() {
    if (isItemInActiveFolder(currentArticleData)) {
      btnAddToFolder.classList.add('is-saved');
      btnAddToFolderLabel.textContent = 'Mettre à jour dans le dossier';
    } else {
      btnAddToFolder.classList.remove('is-saved');
      btnAddToFolderLabel.textContent = 'Ajouter au dossier actif';
    }
  }

  function syncRepliesSelectState() {
    selectYtRepliesPerThread.disabled = !chkYtReplies.checked;
  }

  // =========================================================================
  // STORAGE & RENDERING
  // =========================================================================
  async function loadStorage() {
    const data = await api.storage.local.get(['folders', 'activeFolderId', 'settings', 'lastExtractedElement']);
    if (data.folders && data.folders.length > 0) {
      folders = data.folders;
    } else {
      folders = [{
        id: 'default',
        name: 'Mon Dossier',
        createdAt: new Date().toISOString(),
        articles: []
      }];
      await api.storage.local.set({ folders });
    }

    activeFolderId = data.activeFolderId || folders[0].id;
    if (data.settings) {
      settings = { ...Exporter.DEFAULT_SETTINGS, ...data.settings };
    }

    selectYtMaxComments.value = String(settings.ytMaxComments ?? 100);
    chkYtReplies.checked = settings.ytIncludeReplies !== false;
    selectYtRepliesPerThread.value = String(settings.ytMaxRepliesPerThread ?? 10);
    chkYtTimestamps.checked = settings.ytIncludeTimestamps !== false;
    syncRepliesSelectState();

    populateSettingsDropdowns();
    renderFolderSelect();
    renderDossierView();
    renderSettingsView();
    renderAiLaunchBar();

    if (data.lastExtractedElement) {
      currentArticleData = data.lastExtractedElement;
      renderArticlePreview(currentArticleData);
      await api.storage.local.remove('lastExtractedElement');
      return true;
    }
    return false;
  }

  function populateSettingsDropdowns() {
    selectPromptPreset.replaceChildren();
    Exporter.PROMPT_PRESETS.forEach(p => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.label;
      selectPromptPreset.appendChild(opt);
    });

    selectPreferredAi.replaceChildren();
    Exporter.AI_PLATFORMS.forEach(ai => {
      const opt = document.createElement('option');
      opt.value = ai.id;
      opt.textContent = ai.name;
      selectPreferredAi.appendChild(opt);
    });
  }

  function renderAiLaunchBar() {
    aiLaunchBar.replaceChildren();
    Exporter.AI_PLATFORMS.forEach(ai => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ai-pill-btn ${ai.id === settings.preferredAi ? 'preferred' : ''}`;
      btn.textContent = `↗ ${ai.name}`;
      btn.title = `Ouvrir ${ai.name}`;
      btn.addEventListener('click', () => {
        Promise.resolve(api.tabs.create({ url: ai.url })).catch(() => {});
      });
      aiLaunchBar.appendChild(btn);
    });
  }

  function renderFolderSelect() {
    selectActiveFolder.replaceChildren();
    folders.forEach(folder => {
      const option = document.createElement('option');
      option.value = folder.id;
      const count = folder.articles?.length || 0;
      option.textContent = `${folder.name} (${count})`;
      if (folder.id === activeFolderId) option.selected = true;
      selectActiveFolder.appendChild(option);
    });

    const activeFolder = getActiveFolder();
    badgeFolderCount.textContent = activeFolder ? (activeFolder.articles?.length || 0) : 0;
    updateAddButtonState();
  }

  async function saveFolders() {
    await api.storage.local.set({ folders, activeFolderId });
    renderFolderSelect();
    renderDossierView();
    try {
      Promise.resolve(api.runtime.sendMessage({ action: 'update_badge' })).catch(() => {});
    } catch (_) {}
  }

  function renderDossierView() {
    const folder = getActiveFolder();
    if (!folder) return;

    dossierCurrentTitle.textContent = folder.name;
    const items = folder.articles || [];
    const totalWords = items.reduce((sum, a) => sum + (a.wordCount || 0), 0);
    const totalTokens = Exporter.estimateTokens(totalWords);
    dossierStats.textContent = `${items.length} source${items.length > 1 ? 's' : ''} • ~${Exporter.formatNumber(totalWords)} mots (${Exporter.formatTokens(totalTokens)})`;

    inlineDeleteFolderBar.classList.add('hidden');
    articlesListContainer.replaceChildren();

    if (items.length === 0) {
      articlesListContainer.appendChild(articlesEmptyState);
      return;
    }

    items.forEach((item, index) => {
      const typeMeta = Exporter.getSourceTypeMeta(item.sourceType);
      const card = document.createElement('div');
      card.className = 'article-item-card';

      const typeIcon = document.createElement('span');
      typeIcon.className = 'article-type-icon';
      typeIcon.title = typeMeta.label;
      typeIcon.textContent = typeMeta.icon;

      const infoCol = document.createElement('div');
      infoCol.className = 'article-info-col';

      const titleDiv = document.createElement('div');
      titleDiv.className = 'article-item-title';
      titleDiv.title = item.title || '';
      titleDiv.textContent = item.title || 'Sans titre';

      const metaDiv = document.createElement('div');
      metaDiv.className = 'article-item-meta';

      const siteSpan = document.createElement('span');
      siteSpan.textContent = item.siteName || 'Web';
      const sepSpan = document.createElement('span');
      sepSpan.textContent = '•';
      const wordsSpan = document.createElement('span');
      wordsSpan.textContent = `~${Exporter.formatNumber(item.wordCount || 0)} mots`;
      metaDiv.append(siteSpan, sepSpan, wordsSpan);

      if (item.publishedTime) {
        const dateSpan = document.createElement('span');
        dateSpan.textContent = `• ${item.publishedTime}`;
        metaDiv.appendChild(dateSpan);
      }

      infoCol.append(titleDiv, metaDiv);

      const btnsDiv = document.createElement('div');
      btnsDiv.className = 'article-card-btns';

      const previewBtn = document.createElement('button');
      previewBtn.className = 'mini-action-icon btn-preview';
      previewBtn.type = 'button';
      previewBtn.title = "Afficher l'aperçu";
      previewBtn.textContent = '👁️';

      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'mini-action-icon trash btn-delete';
      deleteBtn.type = 'button';
      deleteBtn.title = 'Retirer du dossier';
      deleteBtn.textContent = '🗑️';

      btnsDiv.append(previewBtn, deleteBtn);
      card.append(typeIcon, infoCol, btnsDiv);

      previewBtn.addEventListener('click', () => {
        currentArticleData = item;
        renderArticlePreview(item);
        tabBtns[0].click();
      });

      deleteBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        folder.articles.splice(index, 1);
        await saveFolders();
        showToast('Source retirée du dossier', '🗑️');
      });

      articlesListContainer.appendChild(card);
    });
  }

  // =========================================================================
  // INLINE FOLDER CREATION & DELETION
  // =========================================================================
  function openNewFolderInline() {
    tabBtns[0].click();
    inlineNewFolderBar.classList.remove('hidden');
    inputNewFolderName.value = '';
    inputNewFolderName.focus();
  }

  function closeNewFolderInline() {
    inlineNewFolderBar.classList.add('hidden');
    inputNewFolderName.value = '';
  }

  async function confirmNewFolder() {
    const name = inputNewFolderName.value.trim();
    if (!name) {
      inputNewFolderName.focus();
      return;
    }
    const newFolder = {
      id: 'folder_' + Date.now(),
      name,
      createdAt: new Date().toISOString(),
      articles: []
    };
    folders.push(newFolder);
    activeFolderId = newFolder.id;
    closeNewFolderInline();
    await saveFolders();
    showToast(`Dossier « ${name} » créé !`, '📁');
  }

  btnQuickNewFolder.addEventListener('click', () => {
    if (inlineNewFolderBar.classList.contains('hidden')) {
      openNewFolderInline();
    } else {
      closeNewFolderInline();
    }
  });
  btnNewFolderDossier.addEventListener('click', openNewFolderInline);
  btnConfirmNewFolder.addEventListener('click', confirmNewFolder);
  btnCancelNewFolder.addEventListener('click', closeNewFolderInline);
  inputNewFolderName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') confirmNewFolder();
    if (e.key === 'Escape') closeNewFolderInline();
  });

  btnDeleteFolder.addEventListener('click', () => {
    if (folders.length <= 1) {
      showToast('Vous devez conserver au moins un dossier.', '⚠️');
      return;
    }
    const current = getActiveFolder();
    inlineDeleteFolderMsg.textContent = `Supprimer « ${current.name} » (${current.articles?.length || 0} source(s)) ?`;
    inlineDeleteFolderBar.classList.remove('hidden');
  });

  btnCancelDeleteFolder.addEventListener('click', () => {
    inlineDeleteFolderBar.classList.add('hidden');
  });

  btnConfirmDeleteFolder.addEventListener('click', async () => {
    const current = getActiveFolder();
    folders = folders.filter(f => f.id !== current.id);
    activeFolderId = folders[0].id;
    inlineDeleteFolderBar.classList.add('hidden');
    await saveFolders();
    showToast('Dossier supprimé', '🗑️');
  });

  // =========================================================================
  // TAB NAVIGATION & CONTENT SCRIPT HELPERS
  // =========================================================================
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('active'));
      tabContents.forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      const targetId = btn.getAttribute('data-tab');
      document.getElementById(targetId)?.classList.add('active');
      if (targetId === 'tab-dossier') renderDossierView();
    });
  });

  async function getActiveTab() {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    return tab;
  }

  async function ensureContentScriptInjected(tabId) {
    try {
      const pong = await api.tabs.sendMessage(tabId, { action: 'ping' });
      if (pong && pong.ok) return true;
    } catch (_) {}

    try {
      await api.scripting.executeScript({
        target: { tabId },
        files: [
          'lib/readability.min.js',
          'lib/turndown.min.js',
          'content/youtube-extractor.js',
          'content/content-script.js'
        ]
      });
      await api.scripting.insertCSS({
        target: { tabId },
        files: ['content/content-script.css']
      });
      return true;
    } catch (err) {
      console.warn('[Web2AI] Could not inject content script:', err);
      return false;
    }
  }

  async function probeYouTubeMainWorld(tabId, fetchLangVssId = null) {
    try {
      const results = await api.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        args: [fetchLangVssId],
        func: async (requestedVssId) => {
          try {
            let currentVid = '';
            try {
              const u = new URL(window.location.href);
              currentVid = u.searchParams.get('v') || (u.pathname.match(/\/(?:shorts|live)\/([^/?#]+)/)?.[1] || '');
            } catch (_) {}

            const player = document.getElementById('movie_player');
            let pr = (player && typeof player.getPlayerResponse === 'function')
              ? player.getPlayerResponse()
              : null;

            if (pr && currentVid && pr.videoDetails?.videoId && pr.videoDetails.videoId !== currentVid) {
              pr = null;
            }
            if (!pr && window.ytInitialPlayerResponse) {
              const initPr = window.ytInitialPlayerResponse;
              if (!currentVid || !initPr.videoDetails?.videoId || initPr.videoDetails.videoId === currentVid) {
                pr = initPr;
              }
            }

            if (!pr) return null;

            const rawTracks = pr.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
            const captionTracks = rawTracks.map(t => ({
              languageCode: t.languageCode || '',
              vssId: t.vssId || t.languageCode || '',
              name: t.name?.simpleText || t.name?.runs?.map(r => r.text).join('') || t.languageCode || 'Sous-titres',
              baseUrl: t.baseUrl || '',
              kind: t.kind || ''
            }));

            const videoDetails = pr.videoDetails ? {
              videoId: pr.videoDetails.videoId || currentVid,
              title: pr.videoDetails.title || '',
              author: pr.videoDetails.author || '',
              shortDescription: pr.videoDetails.shortDescription || '',
              lengthSeconds: pr.videoDetails.lengthSeconds || ''
            } : null;

            let prefetchedPayload = null;
            if (requestedVssId !== null && captionTracks.length > 0) {
              const chosen = captionTracks.find(t => t.vssId === requestedVssId || t.languageCode === requestedVssId) || captionTracks[0];
              if (chosen && chosen.baseUrl) {
                const tryUrls = [
                  chosen.baseUrl.includes('fmt=') ? chosen.baseUrl : `${chosen.baseUrl}&fmt=json3`,
                  chosen.baseUrl
                ];
                for (const url of tryUrls) {
                  try {
                    const res = await fetch(url, { credentials: 'include' });
                    if (res.ok) {
                      const txt = await res.text();
                      if (txt && txt.trim().length > 0) {
                        prefetchedPayload = txt;
                        break;
                      }
                    }
                  } catch (_) {}
                }
              }
            }

            return { videoDetails, captionTracks, prefetchedPayload };
          } catch (_) {
            return null;
          }
        }
      });
      return results?.[0]?.result || null;
    } catch (err) {
      console.warn('[Web2AI] MAIN world probe skipped:', err);
      return null;
    }
  }

  // =========================================================================
  // PAGE CONTEXT & EXTRACTION (Side Panel aware: transitions cleanly YT <-> Web)
  // =========================================================================
  function resetToStandardUI() {
    isYouTubePage = false;
    ytContext = null;
    ytMainWorldData = null;

    youtubeModePanel.classList.add('hidden');
    standardModesWrapper.classList.remove('hidden');
    if (standardModesGrid.parentElement !== standardModesWrapper) {
      standardModesWrapper.appendChild(standardModesGrid);
    }
  }

  function setupYouTubeUI(info, mainData) {
    isYouTubePage = true;
    ytContext = info;
    ytMainWorldData = mainData;

    youtubeModePanel.classList.remove('hidden');
    standardModesWrapper.classList.add('hidden');
    if (standardModesGrid.parentElement !== ytFallbackModesSlot) {
      ytFallbackModesSlot.appendChild(standardModesGrid);
    }

    const tracks = mainData?.captionTracks || [];
    const subCountLabel = tracks.length > 0
      ? `${tracks.length} piste(s)`
      : (info?.hasTranscriptButton ? 'Transcription dispo' : 'Sous-titres');
    const commLabel = info?.totalCommentsText || `${info?.loadedCommentsCount || 0} comm.`;
    const durLabel = info?.duration ? ` • ${info.duration}` : '';
    ytContextInfo.textContent = `${subCountLabel} • ${commLabel}${durLabel}`;

    // Populate language dropdown without duplicate "(auto-générés)" suffixes
    selectYtLang.replaceChildren();
    if (tracks.length > 0) {
      tracks.forEach(t => {
        const opt = document.createElement('option');
        opt.value = t.vssId || t.languageCode;
        opt.textContent = Exporter.formatTrackLanguageLabel(t.name, t.kind);
        selectYtLang.appendChild(opt);
      });
      const preferred =
        tracks.find(t => t.kind !== 'asr' && t.languageCode?.startsWith('fr')) ||
        tracks.find(t => t.kind !== 'asr') ||
        tracks.find(t => t.languageCode?.startsWith('fr')) ||
        tracks[0];
      if (preferred) selectYtLang.value = preferred.vssId || preferred.languageCode;
    } else {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'Langue auto / Panneau YT';
      selectYtLang.appendChild(opt);
    }
  }

  function updateModeButtonsUI(mode) {
    currentMode = mode;
    btnModeArticle.classList.toggle('active', mode === 'article');
    btnModeFullpage.classList.toggle('active', mode === 'fullpage');
    btnModeElement.classList.toggle('active', mode === 'element');
    btnModeYtSubtitles.classList.toggle('active', mode === 'youtube-subtitles');
    btnModeYtComments.classList.toggle('active', mode === 'youtube-comments');
    btnModeYtFull.classList.toggle('active', mode === 'youtube-full');

    if (isYouTubePage) {
      const showSub = mode === 'youtube-subtitles' || mode === 'youtube-full';
      const showComm = mode === 'youtube-comments' || mode === 'youtube-full';
      ytSubtitlesOptions.classList.toggle('hidden', !showSub);
      ytCommentsOptions.classList.toggle('hidden', !showComm);

      if (mode === 'youtube-subtitles') {
        btnYtRunExtract.textContent = '📝 Extraire les sous-titres';
      } else if (mode === 'youtube-comments') {
        btnYtRunExtract.textContent = Number(selectYtMaxComments.value) === 0
          ? '💬 Extraire les commentaires visibles'
          : '⬇️ Charger & Extraire les commentaires';
      } else if (mode === 'youtube-full') {
        btnYtRunExtract.textContent = '🎬 Extraire la vidéo complète';
      }
    }
  }

  async function extractStandardPage(mode = 'article') {
    showCardLoading('Analyse du contenu de la page...');
    const tab = await getActiveTab();
    if (!tab || !tab.id || RESTRICTED_URL_RE.test(tab.url || '')) {
      showCardError('Page interne du navigateur non supportée.');
      return;
    }

    const injected = await ensureContentScriptInjected(tab.id);
    if (!injected) {
      showCardError(RESTRICTED_PAGE_MSG);
      return;
    }

    try {
      const action = mode === 'fullpage' ? 'extract_full_page' : 'extract_article';
      const response = await api.tabs.sendMessage(tab.id, { action });
      if (response && response.success && response.data) {
        currentArticleData = response.data;
        renderArticlePreview(currentArticleData);
      } else {
        showCardError(response?.error || 'Impossible d\'extraire le texte de cette page.');
      }
    } catch (err) {
      console.error('[Web2AI] Extraction error:', err);
      showCardError('Erreur de communication avec la page.');
    }
  }

  async function runYouTubeExtraction(mode, forceVisibleOnly = false) {
    const tab = await getActiveTab();
    if (!tab || !tab.id) return;

    const injected = await ensureContentScriptInjected(tab.id);
    if (!injected) {
      showCardError(RESTRICTED_PAGE_MSG);
      return;
    }

    const maxComments = forceVisibleOnly ? 0 : Number(selectYtMaxComments.value);
    const includeReplies = chkYtReplies.checked;
    const maxRepliesPerThread = Number(selectYtRepliesPerThread.value);
    const includeTimestamps = chkYtTimestamps.checked;
    const selectedLang = selectYtLang.value;
    const expandVisibleReplies = !forceVisibleOnly && includeReplies;

    const isLongOperation = (mode === 'youtube-comments' || mode === 'youtube-full') &&
      (maxComments !== 0 || expandVisibleReplies);

    isExtracting = true;
    btnYtRunExtract.disabled = true;
    if (isLongOperation) {
      btnYtRunExtract.classList.add('hidden');
      btnYtAbort.classList.remove('hidden');
      btnYtAbort.disabled = false;
      btnYtAbort.textContent = '⏹ Arrêter et exporter ce qui est chargé';
    }

    if (mode === 'youtube-subtitles') {
      showCardLoading('Extraction des sous-titres YouTube...');
    } else if (mode === 'youtube-comments') {
      showCardLoading(isLongOperation
        ? 'Chargement des commentaires sur la page YouTube...'
        : 'Lecture des commentaires visibles...');
    } else {
      showCardLoading('Extraction complète (sous-titres + commentaires)...');
    }

    try {
      let freshMain = ytMainWorldData;
      if (mode === 'youtube-subtitles' || mode === 'youtube-full') {
        freshMain = await probeYouTubeMainWorld(tab.id, selectedLang || '') || ytMainWorldData;
      }

      const options = {
        maxComments,
        includeReplies,
        maxRepliesPerThread,
        expandVisibleReplies,
        includeTimestamps,
        selectedLang,
        tracks: freshMain?.captionTracks || [],
        prefetchedPayload: freshMain?.prefetchedPayload || null,
        playerDetails: freshMain?.videoDetails || null
      };

      const actionMap = {
        'youtube-subtitles': 'extract_youtube_subtitles',
        'youtube-comments': 'extract_youtube_comments',
        'youtube-full': 'extract_youtube_full'
      };

      const response = await api.tabs.sendMessage(tab.id, {
        action: actionMap[mode],
        options
      });

      if (response && response.success && response.data) {
        currentArticleData = response.data;
        renderArticlePreview(currentArticleData);
        if (isLongOperation) {
          showToast('Extraction YouTube terminée !', '✓');
        }
      } else {
        showCardError(response?.error || 'Impossible d\'extraire ce contenu YouTube.');
      }
    } catch (err) {
      console.error('[Web2AI] YouTube extraction error:', err);
      showCardError('Erreur lors de l\'extraction YouTube.');
    } finally {
      isExtracting = false;
      btnYtRunExtract.disabled = false;
      btnYtRunExtract.classList.remove('hidden');
      btnYtAbort.classList.add('hidden');
    }
  }

  function setMode(mode) {
    updateModeButtonsUI(mode);

    if (mode === 'element') {
      triggerElementPicker();
    } else if (mode === 'article' || mode === 'fullpage') {
      extractStandardPage(mode);
    } else if (mode === 'youtube-subtitles') {
      runYouTubeExtraction('youtube-subtitles');
    } else if (mode === 'youtube-comments') {
      runYouTubeExtraction('youtube-comments', true);
    } else if (mode === 'youtube-full') {
      runYouTubeExtraction('youtube-full', true);
    }
  }

  btnModeArticle.addEventListener('click', () => setMode('article'));
  btnModeFullpage.addEventListener('click', () => setMode('fullpage'));
  btnModeElement.addEventListener('click', () => setMode('element'));
  btnModeYtSubtitles.addEventListener('click', () => setMode('youtube-subtitles'));
  btnModeYtComments.addEventListener('click', () => setMode('youtube-comments'));
  btnModeYtFull.addEventListener('click', () => setMode('youtube-full'));

  selectYtMaxComments.addEventListener('change', () => updateModeButtonsUI(currentMode));
  chkYtReplies.addEventListener('change', syncRepliesSelectState);
  btnYtRunExtract.addEventListener('click', () => {
    if (currentMode.startsWith('youtube-')) {
      runYouTubeExtraction(currentMode, false);
    }
  });

  btnYtAbort.addEventListener('click', async () => {
    btnYtAbort.disabled = true;
    btnYtAbort.textContent = 'Finalisation et export...';
    const tab = await getActiveTab();
    if (!tab || !tab.id) return;
    try {
      await api.tabs.sendMessage(tab.id, { action: 'abort_youtube_extraction' });
    } catch (_) {}
  });

  btnRetryExtract.addEventListener('click', () => {
    if (currentMode.startsWith('youtube-')) {
      runYouTubeExtraction(currentMode, false);
    } else {
      extractStandardPage(currentMode);
    }
  });

  btnRefreshPage.addEventListener('click', () => {
    analyzeActiveTab(true);
    showToast('Page réanalysée', '🔄');
  });

  // In Firefox Sidebar mode, do NOT call window.close() — panel stays docked beside the page!
  async function triggerElementPicker() {
    const tab = await getActiveTab();
    if (!tab || !tab.id) return;
    const injected = await ensureContentScriptInjected(tab.id);
    if (!injected) {
      showToast(RESTRICTED_PAGE_MSG, '⚠️');
      return;
    }
    try {
      await api.tabs.sendMessage(tab.id, { action: 'start_element_picker' });
      showToast('Cliquez sur un élément de la page à extraire', '🎯');
    } catch (_) {
      showToast('Impossible de lancer le sélecteur sur cette page.', '✕');
    }
  }

  btnCleanElements.addEventListener('click', async () => {
    const tab = await getActiveTab();
    if (!tab || !tab.id) return;
    const injected = await ensureContentScriptInjected(tab.id);
    if (!injected) {
      showToast(RESTRICTED_PAGE_MSG, '⚠️');
      return;
    }
    try {
      await api.tabs.sendMessage(tab.id, { action: 'start_element_remover' });
      showToast('Mode gomme actif sur la page (Échap pour quitter)', '🧹');
    } catch (_) {
      showToast('Impossible de lancer la gomme sur cette page.', '✕');
    }
  });

  // =========================================================================
  // FOLDER & EXPORT ACTIONS
  // =========================================================================
  selectActiveFolder.addEventListener('change', async (e) => {
    activeFolderId = e.target.value;
    await api.storage.local.set({ activeFolderId });
    renderFolderSelect();
    renderDossierView();
  });

  btnAddToFolder.addEventListener('click', async () => {
    if (!currentArticleData) {
      showToast('Aucune source détectée à ajouter', '✕');
      return;
    }

    const folder = getActiveFolder();
    if (!folder) return;

    const itemType = currentArticleData.sourceType || 'article';
    const item = {
      id: 'src_' + Date.now(),
      ...currentArticleData,
      sourceType: itemType,
      capturedAt: new Date().toISOString()
    };

    const existingIdx = folder.articles.findIndex(
      a => a.url === item.url && (a.sourceType || 'article') === itemType
    );

    if (existingIdx !== -1) {
      folder.articles[existingIdx] = item;
      showToast(`Source mise à jour dans « ${folder.name} » !`, '✓');
    } else {
      folder.articles.push(item);
      showToast(`Source ajoutée à « ${folder.name} » !`, '✓');
    }

    await saveFolders();
  });

  btnDownloadMd.addEventListener('click', () => {
    if (!currentArticleData) return;
    const filename = `${Exporter.sanitizeFilename(currentArticleData.title)}.md`;
    Exporter.downloadFile(currentArticleData.markdown, filename);
    showToast('Fichier Markdown téléchargé !', '📝');
  });

  btnCopyAi.addEventListener('click', async () => {
    if (!currentArticleData) return;
    const promptText = Exporter.buildSingleItemForAI(currentArticleData, settings);
    try {
      await navigator.clipboard.writeText(promptText);
      showToast('Copié ! Prêt à coller dans votre IA (Ctrl+V)', '✨');
    } catch (_) {
      showToast('Erreur lors de la copie', '✕');
    }
  });

  btnDownloadPdf.addEventListener('click', () => {
    if (!currentArticleData) return;
    showToast('Génération du PDF...', '⏳');
    try {
      Exporter.generateDirectPdf(
        currentArticleData.title,
        [currentArticleData],
        `${Exporter.sanitizeFilename(currentArticleData.title)}.pdf`,
        settings
      );
      showToast('PDF téléchargé avec succès !', '📑');
    } catch (err) {
      console.error('[Web2AI] PDF error:', err);
      openPrintView('article');
    }
  });

  async function openPrintView(type = 'article') {
    if (type === 'article' && !currentArticleData) return;
    try {
      const printPayload = {
        type,
        article: currentArticleData,
        folder: getActiveFolder(),
        settings
      };
      await api.storage.local.set({ printPayload });
      await api.tabs.create({ url: api.runtime.getURL('print/print.html') });
    } catch (err) {
      console.error('[Web2AI] Print view error:', err);
      showToast("Erreur lors de l'ouverture de l'aperçu PDF.", '✕');
    }
  }

  btnPrintView.addEventListener('click', () => openPrintView('article'));

  btnCopyUnifiedAi.addEventListener('click', async () => {
    const folder = getActiveFolder();
    if (!folder.articles || folder.articles.length === 0) {
      showToast('Le dossier est vide ! Ajoutez des sources d\'abord.', '⚠️');
      return;
    }
    const unifiedMd = Exporter.buildUnifiedDossierMarkdown(folder, settings, true);
    try {
      await navigator.clipboard.writeText(unifiedMd);
      showToast('Dossier unifié copié ! Collez-le dans votre IA (Ctrl+V).', '✨');
    } catch (_) {
      showToast('Erreur lors de la copie', '✕');
    }
  });

  btnExportUnifiedMd.addEventListener('click', () => {
    const folder = getActiveFolder();
    if (!folder.articles || folder.articles.length === 0) {
      showToast('Le dossier est vide !', '⚠️');
      return;
    }
    const unifiedMd = Exporter.buildUnifiedDossierMarkdown(folder, settings, true);
    const filename = `Dossier_${Exporter.sanitizeFilename(folder.name)}_WebToAI.md`;
    Exporter.downloadFile(unifiedMd, filename);
    showToast('Dossier Markdown téléchargé !', '📦');
  });

  btnExportUnifiedPdf.addEventListener('click', () => {
    const folder = getActiveFolder();
    if (!folder.articles || folder.articles.length === 0) {
      showToast('Le dossier est vide !', '⚠️');
      return;
    }
    openPrintView('dossier');
  });

  function openManager() {
    Promise.resolve(api.tabs.create({ url: api.runtime.getURL('manager/manager.html') })).catch(() => {});
  }
  btnOpenManager.addEventListener('click', openManager);
  btnOpenFullManager.addEventListener('click', openManager);

  // =========================================================================
  // SETTINGS
  // =========================================================================
  function renderSettingsView() {
    selectPromptPreset.value = settings.promptPreset || 'general';
    inputCustomPrompt.value = settings.promptPreset === 'raw' ? '' : (settings.customPrompt || '');
    inputCustomPrompt.disabled = settings.promptPreset === 'raw';
    selectPreferredAi.value = settings.preferredAi || 'gemini';
    selectPaperFormat.value = settings.paperFormat || 'A4';
    selectFontSize.value = settings.fontSize || '16px';
    selectDefaultYtComments.value = String(settings.ytMaxComments ?? 100);
    selectDefaultYtRepliesPerThread.value = String(settings.ytMaxRepliesPerThread ?? 10);

    orientationBtns.forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-val') === (settings.orientation || 'portrait'));
    });
  }

  selectPromptPreset.addEventListener('change', () => {
    const presetId = selectPromptPreset.value;
    settings.promptPreset = presetId;
    if (presetId === 'raw') {
      inputCustomPrompt.value = '';
      inputCustomPrompt.disabled = true;
    } else {
      inputCustomPrompt.disabled = false;
      if (presetId !== 'custom') {
        const preset = Exporter.getPresetById(presetId);
        inputCustomPrompt.value = preset.prompt;
      }
    }
  });

  inputCustomPrompt.addEventListener('input', () => {
    if (selectPromptPreset.value !== 'custom' && selectPromptPreset.value !== 'raw') {
      selectPromptPreset.value = 'custom';
      settings.promptPreset = 'custom';
    }
  });

  orientationBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      orientationBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      settings.orientation = btn.getAttribute('data-val');
    });
  });

  btnSaveSettings.addEventListener('click', async () => {
    settings.promptPreset = selectPromptPreset.value;
    settings.customPrompt = settings.promptPreset === 'raw' ? '' : inputCustomPrompt.value;
    settings.preferredAi = selectPreferredAi.value;
    settings.paperFormat = selectPaperFormat.value;
    settings.fontSize = selectFontSize.value;
    settings.ytMaxComments = Number(selectDefaultYtComments.value);
    settings.ytMaxRepliesPerThread = Number(selectDefaultYtRepliesPerThread.value);

    selectYtMaxComments.value = String(settings.ytMaxComments);
    selectYtRepliesPerThread.value = String(settings.ytMaxRepliesPerThread);

    await api.storage.local.set({ settings });
    renderAiLaunchBar();
    showToast('Options enregistrées !', '✓');
  });

  // =========================================================================
  // REACTIVE ACTIVE TAB ANALYZER (Side Panel Lifecycle)
  // =========================================================================
  async function analyzeActiveTab(forceFresh = false, skipIfPreloaded = false) {
    if (isExtracting) return;

    const tab = await getActiveTab();
    if (!tab || !tab.id || RESTRICTED_URL_RE.test(tab.url || '')) {
      resetToStandardUI();
      if (!skipIfPreloaded) {
        showCardError('Ouvrez une page web ou une vidéo YouTube pour capturer son contenu.');
      }
      return;
    }

    if (!forceFresh && tab.url && tab.url === lastAnalyzedUrl && currentArticleData) {
      return;
    }
    lastAnalyzedUrl = tab.url || '';

    const injected = await ensureContentScriptInjected(tab.id);
    if (!injected) {
      resetToStandardUI();
      if (!skipIfPreloaded) {
        showCardError(RESTRICTED_PAGE_MSG);
      }
      return;
    }

    let mainData = null;
    if (/youtube\.com\/(?:watch|shorts|live)/i.test(tab.url || '')) {
      mainData = await probeYouTubeMainWorld(tab.id, null);
    }

    let pageCtx = null;
    try {
      pageCtx = await api.tabs.sendMessage(tab.id, {
        action: 'get_page_context',
        playerDetails: mainData?.videoDetails || null
      });
    } catch (_) {}

    if (pageCtx && pageCtx.isYouTube) {
      setupYouTubeUI(pageCtx.ytInfo, mainData);
      if (!skipIfPreloaded) {
        const hasSubs = (mainData?.captionTracks?.length || 0) > 0 || pageCtx.ytInfo?.hasTranscriptButton;
        if (hasSubs) {
          updateModeButtonsUI('youtube-subtitles');
          await runYouTubeExtraction('youtube-subtitles');
        } else {
          updateModeButtonsUI('youtube-comments');
          await runYouTubeExtraction('youtube-comments', true);
        }
      } else {
        updateModeButtonsUI(
          currentArticleData?.sourceType?.startsWith('youtube-')
            ? currentArticleData.sourceType
            : 'youtube-comments'
        );
      }
    } else {
      resetToStandardUI();
      updateModeButtonsUI('article');
      if (!skipIfPreloaded) {
        await extractStandardPage('article');
      }
    }
  }

  function scheduleTabReanalyze(forceFresh = false) {
    clearTimeout(navDebounceTimer);
    navDebounceTimer = setTimeout(() => {
      analyzeActiveTab(forceFresh, false);
    }, 450);
  }

  // React to tab switches and URL navigations (including YouTube SPA video switches)
  api.tabs.onActivated.addListener(() => {
    scheduleTabReanalyze(true);
  });

  api.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (!tab || !tab.active) return;
    if (changeInfo.status === 'complete' || changeInfo.url) {
      scheduleTabReanalyze(Boolean(changeInfo.url));
    }
  });

  // React live to storage updates (Element Picker capture, Manager edits, etc.)
  api.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;

    if (changes.lastExtractedElement && changes.lastExtractedElement.newValue) {
      currentArticleData = changes.lastExtractedElement.newValue;
      renderArticlePreview(currentArticleData);
      Promise.resolve(api.storage.local.remove('lastExtractedElement')).catch(() => {});
      showToast('Nouvelle capture prête !', '🎯');
    }

    if (changes.folders && changes.folders.newValue) {
      folders = changes.folders.newValue;
      renderFolderSelect();
      renderDossierView();
    }

    if (changes.activeFolderId && changes.activeFolderId.newValue) {
      activeFolderId = changes.activeFolderId.newValue;
      renderFolderSelect();
      renderDossierView();
    }

    if (changes.settings && changes.settings.newValue) {
      settings = { ...Exporter.DEFAULT_SETTINGS, ...changes.settings.newValue };
      renderSettingsView();
      renderAiLaunchBar();
      selectYtRepliesPerThread.value = String(settings.ytMaxRepliesPerThread ?? 10);
      syncRepliesSelectState();
    }
  });

  // Live progress updates from YouTube content script
  api.runtime.onMessage.addListener((request) => {
    if (request && request.action === 'youtube_extraction_progress' && isExtracting) {
      if (request.message) {
        cardLoadingText.textContent = request.message;
      }
    }
  });

  // Initialize
  const hadLastExtracted = await loadStorage();
  await analyzeActiveTab(true, hadLastExtracted);
});
