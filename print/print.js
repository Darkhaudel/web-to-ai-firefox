/**
 * Web to AI - Print & PDF View Script (Firefox MV3)
 * Formats single sources (web & YouTube) and multi-source dossiers for high-fidelity Firefox PDF printing.
 * Builds all DOM safely without innerHTML using strict allowlist sanitization for extracted HTML.
 */

document.addEventListener('DOMContentLoaded', async () => {
  const api = globalThis.browser ?? globalThis.chrome;
  const Exporter = window.Web2AIExporter;

  const container = document.getElementById('document-render-root');
  const toolbarDocTitle = document.getElementById('toolbar-doc-title');
  const toolbarDocSubtitle = document.getElementById('toolbar-doc-subtitle');
  const fontSizeSelect = document.getElementById('print-font-size');
  const btnTriggerPrint = document.getElementById('btn-trigger-print');
  const btnCopyMd = document.getElementById('btn-copy-md');
  const btnCopyAi = document.getElementById('btn-copy-ai');
  const btnClose = document.getElementById('btn-close-window');
  const printToast = document.getElementById('print-toast');
  const printToastMsg = document.getElementById('print-toast-msg');

  let currentPayload = null;
  let toastTimer = null;

  const ALLOWED_TAGS = new Set([
    'p', 'br', 'hr', 'div', 'span', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'ul', 'ol', 'li', 'dl', 'dt', 'dd',
    'blockquote', 'pre', 'code',
    'strong', 'b', 'em', 'i', 'u', 's', 'del', 'ins', 'mark', 'small', 'sub', 'sup',
    'a', 'img', 'figure', 'figcaption',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
    'details', 'summary', 'time', 'abbr', 'cite', 'q'
  ]);

  const DROPPED_TAGS = new Set([
    'script', 'style', 'iframe', 'object', 'embed', 'applet',
    'form', 'input', 'button', 'textarea', 'select',
    'meta', 'link', 'base', 'noscript', 'svg', 'math', 'template'
  ]);

  const SAFE_ATTRS = new Set([
    'class', 'title', 'alt', 'colspan', 'rowspan', 'scope', 'start', 'datetime', 'lang', 'dir'
  ]);

  function getSafeUrl(rawUrl, allowMailto = false) {
    if (!rawUrl) return null;
    try {
      const parsed = new URL(String(rawUrl), 'https://example.invalid');
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.href;
      }
      if (allowMailto && parsed.protocol === 'mailto:') {
        return parsed.href;
      }
    } catch (_) {}
    return null;
  }

  function sanitizeNodeInto(srcNode, targetParent) {
    if (srcNode.nodeType === Node.TEXT_NODE) {
      targetParent.appendChild(document.createTextNode(srcNode.textContent || ''));
      return;
    }
    if (srcNode.nodeType !== Node.ELEMENT_NODE) return;

    const tag = srcNode.tagName.toLowerCase();
    if (DROPPED_TAGS.has(tag)) return;

    if (!ALLOWED_TAGS.has(tag)) {
      for (const child of srcNode.childNodes) {
        sanitizeNodeInto(child, targetParent);
      }
      return;
    }

    const cleanEl = document.createElement(tag);

    for (const attr of srcNode.attributes) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || name === 'style' || name === 'srcdoc') continue;

      if (SAFE_ATTRS.has(name)) {
        cleanEl.setAttribute(name, attr.value);
      } else if (tag === 'a' && name === 'href') {
        const safeHref = getSafeUrl(attr.value, true);
        if (safeHref) {
          cleanEl.setAttribute('href', safeHref);
          cleanEl.setAttribute('target', '_blank');
          cleanEl.setAttribute('rel', 'noopener noreferrer');
        }
      } else if (tag === 'img' && name === 'src') {
        const safeSrc = getSafeUrl(attr.value, false);
        if (safeSrc) {
          cleanEl.setAttribute('src', safeSrc);
        }
      } else if (tag === 'img' && (name === 'width' || name === 'height')) {
        if (/^\d{1,5}$/.test(attr.value)) {
          cleanEl.setAttribute(name, attr.value);
        }
      }
    }

    if (tag === 'a' && !cleanEl.hasAttribute('href')) {
      for (const child of srcNode.childNodes) {
        sanitizeNodeInto(child, targetParent);
      }
      return;
    }

    if (tag === 'img' && !cleanEl.hasAttribute('src')) {
      return;
    }

    for (const child of srcNode.childNodes) {
      sanitizeNodeInto(child, cleanEl);
    }
    targetParent.appendChild(cleanEl);
  }

  function appendSanitizedHtml(targetEl, rawHtml) {
    if (!rawHtml) return;
    const parsed = new DOMParser().parseFromString(String(rawHtml), 'text/html');
    for (const child of parsed.body.childNodes) {
      sanitizeNodeInto(child, targetEl);
    }
  }

  function showToast(msg) {
    printToastMsg.textContent = msg;
    printToast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => printToast.classList.add('hidden'), 2600);
  }

  function showMessage(text, centered = false) {
    const p = document.createElement('p');
    p.style.color = '#ef4444';
    if (centered) p.style.textAlign = 'center';
    p.textContent = text;
    container.replaceChildren(p);
  }

  function createMetaItem(label, valueText) {
    const span = document.createElement('span');
    span.className = 'meta-item';
    const strong = document.createElement('strong');
    strong.textContent = `${label} `;
    span.appendChild(strong);
    span.appendChild(document.createTextNode(valueText));
    return span;
  }

  function createSourceMetaItem(item) {
    const span = document.createElement('span');
    span.className = 'meta-item';
    const strong = document.createElement('strong');
    strong.textContent = 'Source : ';
    span.appendChild(strong);

    const safeHref = getSafeUrl(item.url, false);
    if (safeHref) {
      const a = document.createElement('a');
      a.href = safeHref;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = item.siteName || item.url;
      span.appendChild(a);
    } else {
      span.appendChild(document.createTextNode(item.siteName || item.url || 'Web'));
    }
    return span;
  }

  function createContentDiv(item) {
    const contentDiv = document.createElement('div');
    contentDiv.className = 'article-content';
    if (item.html) {
      appendSanitizedHtml(contentDiv, item.html);
    } else {
      const p = document.createElement('p');
      p.textContent = item.textContent || '';
      contentDiv.appendChild(p);
    }
    return contentDiv;
  }

  function renderSingleSource(item) {
    if (!item) return;
    const typeMeta = Exporter.getSourceTypeMeta(item.sourceType);
    const tokens = Exporter.estimateTokens(item.wordCount || 0);

    document.title = `${item.title} - Web to AI`;
    toolbarDocTitle.textContent = item.title;
    toolbarDocSubtitle.textContent =
      `${typeMeta.icon} ${typeMeta.label} • ${item.siteName || 'Web'} • ~${Exporter.formatNumber(item.wordCount || 0)} mots (${Exporter.formatTokens(tokens)})`;

    const articleEl = document.createElement('article');
    const header = document.createElement('header');
    header.className = 'article-header';

    const h1 = document.createElement('h1');
    h1.textContent = item.title || 'Sans titre';
    header.appendChild(h1);

    const metaBlock = document.createElement('div');
    metaBlock.className = 'article-meta-block';
    metaBlock.appendChild(createMetaItem('Type :', `${typeMeta.icon} ${typeMeta.label}`));
    metaBlock.appendChild(createSourceMetaItem(item));
    if (item.author) {
      metaBlock.appendChild(createMetaItem('Auteur / Chaîne :', item.author));
    }
    if (item.publishedTime) {
      metaBlock.appendChild(createMetaItem('Date :', item.publishedTime));
    }
    metaBlock.appendChild(
      createMetaItem('Volume :', `~${Exporter.formatNumber(item.wordCount || 0)} mots (${Exporter.formatTokens(tokens)})`)
    );

    header.appendChild(metaBlock);
    articleEl.appendChild(header);
    articleEl.appendChild(createContentDiv(item));

    container.replaceChildren(articleEl);
  }

  function renderUnifiedDossier(folder) {
    if (!folder) return;
    const items = folder.articles || [];
    const totalWords = items.reduce((sum, a) => sum + (a.wordCount || 0), 0);
    const totalTokens = Exporter.estimateTokens(totalWords);

    document.title = `Dossier - ${folder.name} - Web to AI`;
    toolbarDocTitle.textContent = `Dossier : ${folder.name}`;
    toolbarDocSubtitle.textContent = `${items.length} source(s) • ~${Exporter.formatNumber(totalWords)} mots (${Exporter.formatTokens(totalTokens)})`;

    const dateStr = new Date().toLocaleDateString('fr-FR', {
      year: 'numeric', month: 'long', day: 'numeric'
    });
    const sources = [...new Set(items.map(a => a.siteName).filter(Boolean))].join(', ') || 'Sources diverses';

    const fragment = document.createDocumentFragment();

    // Cover
    const cover = document.createElement('section');
    cover.className = 'dossier-cover';

    const coverTag = document.createElement('div');
    coverTag.className = 'dossier-cover-tag';
    coverTag.textContent = 'Dossier de Sources & Contexte IA';
    cover.appendChild(coverTag);

    const coverTitle = document.createElement('h1');
    coverTitle.className = 'dossier-cover-title';
    coverTitle.textContent = folder.name || 'Sans titre';
    cover.appendChild(coverTitle);

    const coverMeta = document.createElement('div');
    coverMeta.className = 'dossier-cover-meta';
    const metaRows = [
      ['Date de constitution :', dateStr],
      ['Volume :', `${items.length} source(s) • ~${Exporter.formatNumber(totalWords)} mots (${Exporter.formatTokens(totalTokens)})`],
      ['Sources regroupées :', sources]
    ];
    metaRows.forEach(([label, val]) => {
      const p = document.createElement('p');
      const strong = document.createElement('strong');
      strong.textContent = `${label} `;
      p.appendChild(strong);
      p.appendChild(document.createTextNode(val));
      coverMeta.appendChild(p);
    });
    cover.appendChild(coverMeta);
    fragment.appendChild(cover);

    // Table of contents
    const toc = document.createElement('nav');
    toc.className = 'dossier-toc';
    const tocHeading = document.createElement('h2');
    tocHeading.textContent = '📑 Sommaire des sources du dossier';
    toc.appendChild(tocHeading);

    const ol = document.createElement('ol');
    items.forEach((item, idx) => {
      const typeMeta = Exporter.getSourceTypeMeta(item.sourceType);
      const li = document.createElement('li');
      const strong = document.createElement('strong');
      strong.textContent = `Source ${idx + 1} (${typeMeta.icon} ${typeMeta.label}) :`;
      li.appendChild(strong);
      li.appendChild(document.createTextNode(` ${item.title || 'Sans titre'} `));
      const detail = document.createElement('span');
      detail.textContent = `(${item.siteName || 'Web'} — ${item.publishedTime || 'Date N/C'})`;
      li.appendChild(detail);
      ol.appendChild(li);
    });
    toc.appendChild(ol);
    fragment.appendChild(toc);

    const initialSep = document.createElement('div');
    initialSep.className = 'page-separator';
    fragment.appendChild(initialSep);

    // Articles
    items.forEach((item, idx) => {
      const typeMeta = Exporter.getSourceTypeMeta(item.sourceType);
      const articleEl = document.createElement('article');
      articleEl.className = 'dossier-article-section';

      const header = document.createElement('header');
      header.className = 'article-header';

      const badge = document.createElement('span');
      badge.style.fontSize = '12px';
      badge.style.fontWeight = '700';
      badge.style.color = '#4f46e5';
      badge.style.textTransform = 'uppercase';
      badge.textContent = `Source ${idx + 1} sur ${items.length} — ${typeMeta.icon} ${typeMeta.label}`;
      header.appendChild(badge);

      const h1 = document.createElement('h1');
      h1.textContent = item.title || 'Sans titre';
      header.appendChild(h1);

      const metaBlock = document.createElement('div');
      metaBlock.className = 'article-meta-block';
      metaBlock.appendChild(createSourceMetaItem(item));
      if (item.author) {
        metaBlock.appendChild(createMetaItem('Auteur / Chaîne :', item.author));
      }
      if (item.publishedTime) {
        metaBlock.appendChild(createMetaItem('Date :', item.publishedTime));
      }
      metaBlock.appendChild(
        createMetaItem('Longueur :', `~${Exporter.formatNumber(item.wordCount || 0)} mots`)
      );
      header.appendChild(metaBlock);

      articleEl.appendChild(header);
      articleEl.appendChild(createContentDiv(item));
      fragment.appendChild(articleEl);

      if (idx < items.length - 1) {
        const sep = document.createElement('div');
        sep.className = 'page-separator';
        fragment.appendChild(sep);
      }
    });

    container.replaceChildren(fragment);
  }

  try {
    const data = await api.storage.local.get('printPayload');
    currentPayload = data.printPayload;

    if (!currentPayload) {
      showMessage('Aucune donnée de document trouvée.', true);
      return;
    }

    if (currentPayload.settings?.fontSize) {
      fontSizeSelect.value = currentPayload.settings.fontSize;
      document.documentElement.style.setProperty('--font-base', currentPayload.settings.fontSize);
    }

    if (currentPayload.type === 'article') {
      renderSingleSource(currentPayload.article);
    } else if (currentPayload.type === 'dossier') {
      renderUnifiedDossier(currentPayload.folder);
    }
  } catch (err) {
    console.error('[Web2AI Print] Error loading data:', err);
    showMessage(`Erreur lors du chargement : ${err?.message || 'inconnue'}`);
  }

  fontSizeSelect.addEventListener('change', (e) => {
    document.documentElement.style.setProperty('--font-base', e.target.value);
  });

  btnTriggerPrint.addEventListener('click', () => window.print());

  btnCopyMd.addEventListener('click', async () => {
    if (!currentPayload) return;
    const md = currentPayload.type === 'article'
      ? (currentPayload.article?.markdown || '')
      : Exporter.buildUnifiedDossierMarkdown(currentPayload.folder, currentPayload.settings, false);
    try {
      await navigator.clipboard.writeText(md);
      showToast('📝 Markdown copié dans le presse-papier !');
    } catch (_) {
      showToast('✕ Erreur lors de la copie dans le presse-papier.');
    }
  });

  btnCopyAi.addEventListener('click', async () => {
    if (!currentPayload) return;
    const fullText = currentPayload.type === 'article'
      ? Exporter.buildSingleItemForAI(currentPayload.article, currentPayload.settings)
      : Exporter.buildUnifiedDossierMarkdown(currentPayload.folder, currentPayload.settings, true);
    try {
      await navigator.clipboard.writeText(fullText);
      showToast('✨ Contenu copié ! Prêt à coller dans votre IA.');
    } catch (_) {
      showToast('✕ Erreur lors de la copie dans le presse-papier.');
    }
  });

  btnClose.addEventListener('click', () => window.close());
});
