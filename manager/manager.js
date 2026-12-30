/**
 * Web to AI - Full Manager Script (Firefox MV3)
 * Manage dossiers, sources (web & YouTube), search, backup/restore, unified markdown, and AI prompts.
 * Builds all DOM elements safely without innerHTML.
 */

document.addEventListener('DOMContentLoaded', async () => {
  const api = globalThis.browser ?? globalThis.chrome;
  const Exporter = window.Web2AIExporter;

  let folders = [];
  let activeFolderId = 'default';
  let settings = { ...Exporter.DEFAULT_SETTINGS };
  let currentPreviewTab = 'prompt';
  let searchQuery = '';
  let toastTimer = null;

  // DOM Elements
  const folderList = document.getElementById('folder-list');
  const btnCreateFolder = document.getElementById('btn-create-folder');
  const currentFolderTitle = document.getElementById('current-folder-title');
  const currentFolderMeta = document.getElementById('current-folder-meta');
  const btnRenameFolder = document.getElementById('btn-rename-folder');
  const panelArticleCount = document.getElementById('panel-article-count');
  const btnClearArticles = document.getElementById('btn-clear-articles');
  const inputSearchSources = document.getElementById('input-search-sources');
  const articlesCardsContainer = document.getElementById('articles-cards-container');

  const btnCopyAiPrompt = document.getElementById('btn-copy-ai-prompt');
  const btnDownloadUnifiedMd = document.getElementById('btn-download-unified-md');
  const btnPrintUnifiedPdf = document.getElementById('btn-print-unified-pdf');
  const managerAiLinks = document.getElementById('manager-ai-links');

  const previewTabs = document.querySelectorAll('.preview-tab');
  const previewViews = document.querySelectorAll('.preview-view');
  const codePromptPreview = document.getElementById('code-prompt-preview');
  const codeMarkdownPreview = document.getElementById('code-markdown-preview');
  const selectFolderPreset = document.getElementById('select-folder-preset');
  const textareaFolderPrompt = document.getElementById('textarea-folder-prompt');
  const btnSaveFolderPrompt = document.getElementById('btn-save-folder-prompt');
  const btnCopyPreviewContent = document.getElementById('btn-copy-preview-content');

  const btnBackupExport = document.getElementById('btn-backup-export');
  const btnBackupImport = document.getElementById('btn-backup-import');
  const inputImportFile = document.getElementById('input-import-file');

  const managerToast = document.getElementById('manager-toast');
  const toastIcon = document.getElementById('toast-icon');
  const toastMsg = document.getElementById('toast-msg');

  function getSafeHttpUrl(rawUrl) {
    if (!rawUrl) return null;
    try {
      const parsed = new URL(String(rawUrl));
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.href;
      }
    } catch (_) {}
    return null;
  }

  function showToast(message, icon = '✓') {
    toastIcon.textContent = icon;
    toastMsg.textContent = message;
    managerToast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      managerToast.classList.add('hidden');
    }, 2800);
  }

  function notifyBadgeUpdate() {
    try {
      Promise.resolve(api.runtime.sendMessage({ action: 'update_badge' })).catch(() => {});
    } catch (_) {}
  }

  function populatePresetDropdown() {
    selectFolderPreset.replaceChildren();
    Exporter.PROMPT_PRESETS.forEach(p => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.label;
      selectFolderPreset.appendChild(opt);
    });
  }

  function renderAiQuickLinks() {
    managerAiLinks.replaceChildren();
    Exporter.AI_PLATFORMS.slice(0, 4).forEach(ai => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn-ai-quick ${ai.id === settings.preferredAi ? 'preferred' : ''}`;
      btn.textContent = `↗ ${ai.name}`;
      btn.title = `Ouvrir ${ai.name}`;
      btn.addEventListener('click', () => {
        Promise.resolve(api.tabs.create({ url: ai.url })).catch(() => {});
      });
      managerAiLinks.appendChild(btn);
    });
  }

  async function loadData() {
    const data = await api.storage.local.get(['folders', 'activeFolderId', 'settings']);
    folders = (data.folders && data.folders.length > 0) ? data.folders : [{
      id: 'default',
      name: 'Mon Dossier',
      createdAt: new Date().toISOString(),
      articles: []
    }];
    activeFolderId = data.activeFolderId || folders[0].id;
    if (data.settings) settings = { ...Exporter.DEFAULT_SETTINGS, ...data.settings };

    populatePresetDropdown();
    renderAiQuickLinks();
    renderFolders();
    renderActiveFolderWorkspace();
  }

  function getActiveFolder() {
    return folders.find(f => f.id === activeFolderId) || folders[0];
  }

  async function saveToStorage() {
    await api.storage.local.set({ folders, activeFolderId, settings });
    notifyBadgeUpdate();
    renderFolders();
    renderActiveFolderWorkspace();
  }

  function renderFolders() {
    folderList.replaceChildren();
    folders.forEach(folder => {
      const item = document.createElement('div');
      item.className = `folder-item ${folder.id === activeFolderId ? 'active' : ''}`;
      const count = folder.articles?.length || 0;
      const canDelete = folders.length > 1;

      const nameSpan = document.createElement('span');
      nameSpan.textContent = folder.name;

      const rightDiv = document.createElement('div');
      rightDiv.className = 'folder-item-right';

      if (canDelete) {
        const delBtn = document.createElement('button');
        delBtn.className = 'btn-folder-del';
        delBtn.type = 'button';
        delBtn.title = 'Supprimer ce dossier';
        delBtn.textContent = '🗑️';
        delBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (confirm(`Supprimer le dossier « ${folder.name} » et ses ${count} source(s) ?`)) {
            folders = folders.filter(f => f.id !== folder.id);
            if (activeFolderId === folder.id) activeFolderId = folders[0].id;
            await saveToStorage();
            showToast('Dossier supprimé', '🗑️');
          }
        });
        rightDiv.appendChild(delBtn);
      }

      const badge = document.createElement('span');
      badge.className = 'folder-badge';
      badge.textContent = String(count);
      rightDiv.appendChild(badge);

      item.append(nameSpan, rightDiv);

      item.addEventListener('click', async () => {
        activeFolderId = folder.id;
        await api.storage.local.set({ activeFolderId });
        renderFolders();
        renderActiveFolderWorkspace();
      });

      folderList.appendChild(item);
    });
  }

  function renderActiveFolderWorkspace() {
    const folder = getActiveFolder();
    if (!folder) return;

    currentFolderTitle.textContent = folder.name;
    const items = folder.articles || [];
    const totalWords = items.reduce((sum, a) => sum + (a.wordCount || 0), 0);
    const totalTokens = Exporter.estimateTokens(totalWords);
    const dateFormatted = new Date(folder.createdAt).toLocaleDateString('fr-FR');
    currentFolderMeta.textContent =
      `${items.length} source(s) • ~${Exporter.formatNumber(totalWords)} mots (${Exporter.formatTokens(totalTokens)}) • Créé le ${dateFormatted}`;
    panelArticleCount.textContent = String(items.length);

    renderArticlesList(folder);
    renderPreviews(folder);
  }

  function renderArticlesList(folder) {
    articlesCardsContainer.replaceChildren();
    const allItems = folder.articles || [];
    const q = searchQuery.trim().toLowerCase();

    const filtered = q
      ? allItems
          .map((item, origIdx) => ({ item, origIdx }))
          .filter(({ item }) =>
            (item.title || '').toLowerCase().includes(q) ||
            (item.siteName || '').toLowerCase().includes(q) ||
            (item.author || '').toLowerCase().includes(q) ||
            (item.excerpt || '').toLowerCase().includes(q)
          )
      : allItems.map((item, origIdx) => ({ item, origIdx }));

    if (allItems.length === 0) {
      const emptyBox = document.createElement('div');
      emptyBox.style.textAlign = 'center';
      emptyBox.style.padding = '40px 20px';
      emptyBox.style.color = '#64748b';

      const icon = document.createElement('div');
      icon.style.fontSize = '32px';
      icon.style.marginBottom = '8px';
      icon.textContent = '📚';

      const p = document.createElement('p');
      const strong = document.createElement('strong');
      strong.textContent = 'Ce dossier est vide.';
      p.appendChild(strong);

      const small = document.createElement('small');
      small.textContent = "Naviguez sur des articles web ou des vidéos YouTube et utilisez l'extension Web to AI pour ajouter des sources.";

      emptyBox.append(icon, p, small);
      articlesCardsContainer.appendChild(emptyBox);
      return;
    }

    if (filtered.length === 0) {
      const emptySearch = document.createElement('div');
      emptySearch.style.textAlign = 'center';
      emptySearch.style.padding = '30px 20px';
      emptySearch.style.color = '#64748b';

      const p = document.createElement('p');
      p.textContent = `Aucune source ne correspond à « ${searchQuery} ».`;
      emptySearch.appendChild(p);
      articlesCardsContainer.appendChild(emptySearch);
      return;
    }

    filtered.forEach(({ item, origIdx }) => {
      const typeMeta = Exporter.getSourceTypeMeta(item.sourceType);
      const tokens = Exporter.estimateTokens(item.wordCount || 0);
      const card = document.createElement('div');
      card.className = 'manager-article-card';

      // Header
      const header = document.createElement('div');
      header.className = 'mac-header';
      const titleEl = document.createElement('h4');
      titleEl.className = 'mac-title';
      titleEl.textContent = `${origIdx + 1}. ${item.title || 'Sans titre'}`;
      const badgeEl = document.createElement('span');
      badgeEl.className = `mac-type-badge ${typeMeta.badgeClass}`;
      badgeEl.textContent = `${typeMeta.icon} ${typeMeta.label}`;
      header.append(titleEl, badgeEl);

      // Meta
      const metaDiv = document.createElement('div');
      metaDiv.className = 'mac-meta';
      const sourceSpan = document.createElement('span');
      sourceSpan.appendChild(document.createTextNode('Source : '));
      const sourceStrong = document.createElement('strong');
      sourceStrong.textContent = item.siteName || 'Web';
      sourceSpan.appendChild(sourceStrong);
      metaDiv.appendChild(sourceSpan);

      if (item.author) {
        const authorSpan = document.createElement('span');
        authorSpan.textContent = `Auteur : ${item.author}`;
        metaDiv.appendChild(authorSpan);
      }
      if (item.publishedTime) {
        const dateSpan = document.createElement('span');
        dateSpan.textContent = `Date : ${item.publishedTime}`;
        metaDiv.appendChild(dateSpan);
      }
      const wordsSpan = document.createElement('span');
      wordsSpan.textContent = `~${Exporter.formatNumber(item.wordCount || 0)} mots (${Exporter.formatTokens(tokens)})`;
      metaDiv.appendChild(wordsSpan);

      // Excerpt
      const excerptEl = document.createElement('p');
      excerptEl.className = 'mac-excerpt';
      excerptEl.textContent = item.excerpt || (item.textContent ? item.textContent.slice(0, 160) + '...' : '');

      // Actions
      const actionsDiv = document.createElement('div');
      actionsDiv.className = 'mac-actions';

      const safeUrl = getSafeHttpUrl(item.url);
      if (safeUrl) {
        const linkEl = document.createElement('a');
        linkEl.href = safeUrl;
        linkEl.target = '_blank';
        linkEl.rel = 'noopener noreferrer';
        linkEl.className = 'mac-link';
        linkEl.textContent = 'Ouvrir la source ↗';
        actionsDiv.appendChild(linkEl);
      } else {
        const noLink = document.createElement('span');
        noLink.className = 'mac-link';
        noLink.textContent = 'URL non disponible';
        actionsDiv.appendChild(noLink);
      }

      const btnGroup = document.createElement('div');
      btnGroup.className = 'mac-btn-group';

      const btnDownloadOne = document.createElement('button');
      btnDownloadOne.className = 'btn-mac-icon btn-download-one';
      btnDownloadOne.type = 'button';
      btnDownloadOne.title = 'Télécharger cette source (.md)';
      btnDownloadOne.textContent = '📝';
      btnDownloadOne.addEventListener('click', () => {
        const filename = `${Exporter.sanitizeFilename(item.title)}.md`;
        Exporter.downloadFile(item.markdown || item.markdownBody || '', filename);
        showToast('Source Markdown téléchargée !', '📝');
      });
      btnGroup.appendChild(btnDownloadOne);

      if (!q && origIdx > 0) {
        const btnUp = document.createElement('button');
        btnUp.className = 'btn-mac-icon btn-move-up';
        btnUp.type = 'button';
        btnUp.title = 'Monter';
        btnUp.textContent = '▲';
        btnUp.addEventListener('click', async () => {
          const temp = allItems[origIdx];
          allItems[origIdx] = allItems[origIdx - 1];
          allItems[origIdx - 1] = temp;
          await saveToStorage();
        });
        btnGroup.appendChild(btnUp);
      }

      if (!q && origIdx < allItems.length - 1) {
        const btnDown = document.createElement('button');
        btnDown.className = 'btn-mac-icon btn-move-down';
        btnDown.type = 'button';
        btnDown.title = 'Descendre';
        btnDown.textContent = '▼';
        btnDown.addEventListener('click', async () => {
          const temp = allItems[origIdx];
          allItems[origIdx] = allItems[origIdx + 1];
          allItems[origIdx + 1] = temp;
          await saveToStorage();
        });
        btnGroup.appendChild(btnDown);
      }

      const btnDelete = document.createElement('button');
      btnDelete.className = 'btn-mac-icon trash btn-delete-art';
      btnDelete.type = 'button';
      btnDelete.title = 'Retirer de ce dossier';
      btnDelete.textContent = '🗑️';
      btnDelete.addEventListener('click', async () => {
        if (confirm(`Retirer « ${item.title} » du dossier ?`)) {
          allItems.splice(origIdx, 1);
          await saveToStorage();
          showToast('Source retirée du dossier', '🗑️');
        }
      });
      btnGroup.appendChild(btnDelete);

      actionsDiv.appendChild(btnGroup);
      card.append(header, metaDiv, excerptEl, actionsDiv);
      articlesCardsContainer.appendChild(card);
    });
  }

  function renderPreviews(folder) {
    const promptText = Exporter.buildUnifiedDossierMarkdown(folder, settings, true);
    const rawMdText = Exporter.buildUnifiedDossierMarkdown(folder, settings, false);

    codePromptPreview.textContent = promptText;
    codeMarkdownPreview.textContent = rawMdText;

    const currentPrompt = Exporter.getEffectivePrompt(folder, settings);
    const matchingPreset = Exporter.PROMPT_PRESETS.find(
      p => p.id !== 'custom' && p.prompt === currentPrompt
    );
    selectFolderPreset.value = matchingPreset ? matchingPreset.id : 'custom';
    textareaFolderPrompt.value = currentPrompt;
    textareaFolderPrompt.disabled = selectFolderPreset.value === 'raw';
  }

  // Search filter
  inputSearchSources.addEventListener('input', (e) => {
    searchQuery = e.target.value || '';
    renderArticlesList(getActiveFolder());
  });

  // Preview Tabs
  previewTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      previewTabs.forEach(t => t.classList.remove('active'));
      previewViews.forEach(v => v.classList.remove('active'));
      tab.classList.add('active');
      currentPreviewTab = tab.getAttribute('data-view');
      document.getElementById(`view-${currentPreviewTab}`)?.classList.add('active');
    });
  });

  selectFolderPreset.addEventListener('change', () => {
    const presetId = selectFolderPreset.value;
    if (presetId === 'raw') {
      textareaFolderPrompt.value = '';
      textareaFolderPrompt.disabled = true;
    } else {
      textareaFolderPrompt.disabled = false;
      if (presetId !== 'custom') {
        textareaFolderPrompt.value = Exporter.getPresetById(presetId).prompt;
      }
    }
  });

  textareaFolderPrompt.addEventListener('input', () => {
    if (selectFolderPreset.value !== 'custom' && selectFolderPreset.value !== 'raw') {
      selectFolderPreset.value = 'custom';
    }
  });

  btnCopyPreviewContent.addEventListener('click', async () => {
    const folder = getActiveFolder();
    let textToCopy = '';
    if (currentPreviewTab === 'prompt') {
      textToCopy = Exporter.buildUnifiedDossierMarkdown(folder, settings, true);
    } else if (currentPreviewTab === 'markdown') {
      textToCopy = Exporter.buildUnifiedDossierMarkdown(folder, settings, false);
    } else {
      textToCopy = textareaFolderPrompt.value;
    }
    try {
      await navigator.clipboard.writeText(textToCopy);
      showToast('Copié dans le presse-papier !', '✓');
    } catch (_) {
      showToast('Erreur lors de la copie dans le presse-papier.', '✕');
    }
  });

  btnSaveFolderPrompt.addEventListener('click', async () => {
    const folder = getActiveFolder();
    folder.customPrompt = selectFolderPreset.value === 'raw' ? '' : textareaFolderPrompt.value;
    await saveToStorage();
    showToast('Consigne enregistrée pour ce dossier !', '✓');
  });

  btnCopyAiPrompt.addEventListener('click', async () => {
    const folder = getActiveFolder();
    if (!folder.articles || folder.articles.length === 0) {
      showToast('Le dossier est vide !', '⚠️');
      return;
    }
    const fullPrompt = Exporter.buildUnifiedDossierMarkdown(folder, settings, true);
    try {
      await navigator.clipboard.writeText(fullPrompt);
      showToast('Dossier complet copié ! Prêt à coller dans votre IA (Ctrl+V).', '✨');
    } catch (_) {
      showToast('Erreur lors de la copie dans le presse-papier.', '✕');
    }
  });

  btnDownloadUnifiedMd.addEventListener('click', () => {
    const folder = getActiveFolder();
    if (!folder.articles || folder.articles.length === 0) {
      showToast('Le dossier est vide !', '⚠️');
      return;
    }
    const mdText = Exporter.buildUnifiedDossierMarkdown(folder, settings, true);
    const filename = `Dossier_${Exporter.sanitizeFilename(folder.name)}_WebToAI.md`;
    Exporter.downloadFile(mdText, filename);
    showToast('Fichier Markdown téléchargé !', '📝');
  });

  btnPrintUnifiedPdf.addEventListener('click', async () => {
    const folder = getActiveFolder();
    if (!folder.articles || folder.articles.length === 0) {
      showToast('Le dossier est vide !', '⚠️');
      return;
    }
    try {
      const printPayload = { type: 'dossier', folder, settings };
      await api.storage.local.set({ printPayload });
      await api.tabs.create({ url: api.runtime.getURL('print/print.html') });
    } catch (err) {
      console.error('[Web2AI Manager] Print view error:', err);
      showToast("Erreur lors de l'ouverture de la vue d'impression.", '✕');
    }
  });

  btnCreateFolder.addEventListener('click', async () => {
    const name = prompt('Nom du nouveau dossier :', 'Dossier ' + (folders.length + 1));
    if (!name || !name.trim()) return;
    const newFolder = {
      id: 'folder_' + Date.now(),
      name: name.trim(),
      createdAt: new Date().toISOString(),
      articles: []
    };
    folders.push(newFolder);
    activeFolderId = newFolder.id;
    await saveToStorage();
    showToast(`Dossier « ${name.trim()} » créé !`, '📁');
  });

  btnRenameFolder.addEventListener('click', async () => {
    const folder = getActiveFolder();
    const newName = prompt('Renommer le dossier :', folder.name);
    if (!newName || !newName.trim() || newName.trim() === folder.name) return;
    folder.name = newName.trim();
    await saveToStorage();
    showToast(`Dossier renommé en « ${folder.name} »`, '✏️');
  });

  btnClearArticles.addEventListener('click', async () => {
    const folder = getActiveFolder();
    if (!folder.articles || folder.articles.length === 0) return;
    if (confirm(`Voulez-vous vraiment retirer les ${folder.articles.length} source(s) de ce dossier ?`)) {
      folder.articles = [];
      await saveToStorage();
      showToast('Dossier vidé', '🗑️');
    }
  });

  btnBackupExport.addEventListener('click', () => {
    const backupData = {
      version: '2.0',
      exportedAt: new Date().toISOString(),
      folders,
      settings
    };
    const filename = `WebToAI_Sauvegarde_${new Date().toISOString().split('T')[0]}.json`;
    Exporter.downloadFile(JSON.stringify(backupData, null, 2), filename, 'application/json');
    showToast('Sauvegarde exportée !', '💾');
  });

  btnBackupImport.addEventListener('click', () => inputImportFile.click());

  inputImportFile.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const json = JSON.parse(event.target.result);
        if (json.folders && Array.isArray(json.folders)) {
          folders = json.folders;
          activeFolderId = folders[0]?.id || 'default';
          if (json.settings) settings = { ...Exporter.DEFAULT_SETTINGS, ...json.settings };
          await saveToStorage();
          showToast('Sauvegarde restaurée avec succès !', '✓');
        } else {
          alert('Format de sauvegarde invalide.');
        }
      } catch (err) {
        alert('Erreur lors de la lecture du fichier : ' + err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  await loadData();
});
