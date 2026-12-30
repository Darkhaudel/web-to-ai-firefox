/**
 * Web & Dossier to IA - Content Script
 * Extracts articles, page content, handles interactive element picker and remover.
 */

(() => {
  // Prevent duplicate script execution
  if (window.__web2ia_initialized) return;
  window.__web2ia_initialized = true;

  const api = globalThis.browser ?? globalThis.chrome;

  let currentMode = null; // 'picker' | 'remover' | null
  let hoveredElement = null;
  let bannerElement = null;

  // Initialize Turndown Service
  function getTurndownInstance() {
    const Turndown = window.TurndownService || globalThis.TurndownService;
    if (typeof Turndown === 'function') {
      const td = new Turndown({
        headingStyle: 'atx',
        hr: '---',
        bulletListMarker: '-',
        codeBlockStyle: 'fenced',
        emDelimiter: '*'
      });
      // Custom rule to clean empty anchors or junk
      td.addRule('removeJunk', {
        filter: ['script', 'style', 'noscript', 'iframe', 'svg', 'button'],
        replacement: () => ''
      });
      return td;
    }
    return null;
  }

  // Fallback simple HTML to Markdown converter if needed
  function simpleHtmlToMarkdown(htmlOrNode) {
    let div;
    if (typeof htmlOrNode === 'string') {
      const parsed = new DOMParser().parseFromString(htmlOrNode, 'text/html');
      div = parsed.body.cloneNode(true);
    } else {
      div = htmlOrNode.cloneNode(true);
    }

    // Clean junk nodes
    div.querySelectorAll('script, style, noscript, iframe, svg, button, nav, footer, header').forEach(el => el.remove());

    let md = '';
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        return node.textContent.replace(/\s+/g, ' ');
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return '';

      const tag = node.tagName.toLowerCase();
      let inner = Array.from(node.childNodes).map(walk).join('');

      switch (tag) {
        case 'h1': return `\n\n# ${inner.trim()}\n\n`;
        case 'h2': return `\n\n## ${inner.trim()}\n\n`;
        case 'h3': return `\n\n### ${inner.trim()}\n\n`;
        case 'h4': return `\n\n#### ${inner.trim()}\n\n`;
        case 'h5':
        case 'h6': return `\n\n##### ${inner.trim()}\n\n`;
        case 'p': return `\n\n${inner.trim()}\n\n`;
        case 'blockquote': return `\n\n> ${inner.trim().replace(/\n/g, '\n> ')}\n\n`;
        case 'ul': return `\n\n${inner}\n\n`;
        case 'ol': return `\n\n${inner}\n\n`;
        case 'li': return `\n- ${inner.trim()}`;
        case 'strong':
        case 'b': return `**${inner.trim()}**`;
        case 'em':
        case 'i': return `*${inner.trim()}*`;
        case 'a': {
          const href = node.getAttribute('href');
          return href ? `[${inner.trim()}](${href})` : inner;
        }
        case 'br': return '\n';
        case 'hr': return '\n\n---\n\n';
        default: return inner;
      }
    };

    md = walk(div);
    return md.replace(/\n{3,}/g, '\n\n').trim();
  }

  // HTML to Markdown helper
  function convertToMarkdown(elementOrHtml) {
    const td = getTurndownInstance();
    if (td) {
      try {
        if (typeof elementOrHtml === 'string') {
          return td.turndown(elementOrHtml);
        } else {
          return td.turndown(elementOrHtml.innerHTML || elementOrHtml.outerHTML);
        }
      } catch (e) {
        console.warn('[Web2IA] Turndown error, using fallback:', e);
      }
    }
    return simpleHtmlToMarkdown(elementOrHtml);
  }

  // Extract metadata from page
  function extractPageMetadata() {
    const getMeta = (names) => {
      for (const name of names) {
        const el = document.querySelector(`meta[name="${name}"], meta[property="${name}"]`);
        if (el && el.content) return el.content.trim();
      }
      return null;
    };

    // Schema.org JSON-LD extraction
    let schemaAuthor = null;
    let schemaDate = null;
    let schemaTitle = null;
    try {
      const scripts = document.querySelectorAll('script[type="application/ld+json"]');
      for (const script of scripts) {
        const json = JSON.parse(script.textContent || '{}');
        const items = Array.isArray(json) ? json : (json['@graph'] || [json]);
        for (const item of items) {
          if (item['@type'] === 'NewsArticle' || item['@type'] === 'Article' || item['@type'] === 'BlogPosting') {
            if (item.headline) schemaTitle = item.headline;
            if (item.author) {
              schemaAuthor = typeof item.author === 'string' ? item.author : (item.author.name || (Array.isArray(item.author) ? item.author[0]?.name : null));
            }
            if (item.datePublished) schemaDate = item.datePublished;
          }
        }
      }
    } catch (_) {}

    // Title
    const title =
      schemaTitle ||
      getMeta(['og:title', 'twitter:title', 'dc.title']) ||
      document.querySelector('h1')?.textContent?.trim() ||
      document.title.replace(/\s*[-|–—].*$/, '').trim() ||
      document.title;

    // Author
    const author =
      schemaAuthor ||
      getMeta(['author', 'article:author', 'dc.creator', 'byl', 'sailthru.author']) ||
      document.querySelector('[rel="author"], .author, .byline, .c-byline')?.textContent?.trim() ||
      '';

    // Published Date
    const publishedTime =
      schemaDate ||
      getMeta(['article:published_time', 'dc.date', 'date', 'publish-date', 'og:published_time']) ||
      document.querySelector('time[datetime]')?.getAttribute('datetime') ||
      document.querySelector('time')?.textContent?.trim() ||
      '';

    // Site Name
    const siteName =
      getMeta(['og:site_name', 'dc.source']) ||
      window.location.hostname.replace(/^www\./, '');

    // Excerpt
    const excerpt =
      getMeta(['description', 'og:description', 'twitter:description', 'dc.description']) ||
      document.querySelector('p')?.textContent?.trim()?.slice(0, 200) ||
      '';

    return {
      title,
      author,
      publishedTime,
      siteName,
      url: window.location.href,
      excerpt
    };
  }

  // Extract clean article content using Readability or Fallback
  function extractArticleContent() {
    const meta = extractPageMetadata();
    let articleTitle = meta.title;
    let articleHtml = '';
    let articleText = '';
    let author = meta.author;
    let publishedTime = meta.publishedTime;

    const ReadabilityClass = window.Readability || globalThis.Readability;

    if (typeof ReadabilityClass === 'function') {
      try {
        // Clone document to preserve the live DOM
        const docClone = document.cloneNode(true);
        const reader = new ReadabilityClass(docClone);
        const parsed = reader.parse();
        if (parsed && parsed.content) {
          articleHtml = parsed.content;
          articleText = parsed.textContent || '';
          if (parsed.title) articleTitle = parsed.title;
          if (parsed.byline && !author) author = parsed.byline;
          if (parsed.publishedTime && !publishedTime) publishedTime = parsed.publishedTime;
        }
      } catch (err) {
        console.warn('[Web2IA] Readability parse failed, using heuristic extraction:', err);
      }
    }

    // Heuristic Fallback if Readability fails or empty
    if (!articleHtml || articleText.length < 50) {
      const candidates = [
        document.querySelector('article'),
        document.querySelector('[role="main"]'),
        document.querySelector('.article-content, .post-content, .entry-content, .main-content, .story-content, .article__content'),
        document.querySelector('main')
      ].filter(Boolean);

      let bestEl = candidates[0];
      if (!bestEl) {
        // Find container with most paragraph text
        let maxPText = 0;
        document.querySelectorAll('div, section').forEach(el => {
          const ps = el.querySelectorAll('p');
          let totalLen = 0;
          ps.forEach(p => totalLen += p.textContent.length);
          if (totalLen > maxPText) {
            maxPText = totalLen;
            bestEl = el;
          }
        });
      }

      if (!bestEl) bestEl = document.body;

      const clone = bestEl.cloneNode(true);
      clone.querySelectorAll('script, style, noscript, iframe, svg, nav, aside, footer, .ad, .ads, .social-share, .cookie-banner').forEach(el => el.remove());
      articleHtml = clone.innerHTML;
      articleText = clone.textContent || '';
    }

    // Convert to Markdown directly without unsafe innerHTML parsing
    const markdownBody = convertToMarkdown(articleHtml);

    // Format full article Markdown
    const dateFormatted = publishedTime ? (publishedTime.split('T')[0] || publishedTime) : new Date().toLocaleDateString('fr-FR');
    const wordCount = articleText.trim().split(/\s+/).filter(Boolean).length;

    const fullMarkdown = [
      `# ${articleTitle}`,
      ``,
      `> **Source :** [${meta.siteName}](${meta.url})  `,
      author ? `> **Auteur :** ${author}  ` : '',
      dateFormatted ? `> **Date :** ${dateFormatted}  ` : '',
      `> **Longueur :** ~${wordCount} mots`,
      ``,
      `---`,
      ``,
      markdownBody
    ].filter(Boolean).join('\n');

    return {
      sourceType: 'article',
      title: articleTitle,
      author: author || '',
      publishedTime: dateFormatted,
      siteName: meta.siteName,
      url: meta.url,
      excerpt: meta.excerpt,
      wordCount,
      readingTime: Math.max(1, Math.ceil(wordCount / 200)),
      html: articleHtml,
      markdown: fullMarkdown,
      markdownBody,
      textContent: articleText
    };
  }

  // Extract entire page content
  function extractFullPageContent() {
    const meta = extractPageMetadata();
    const clone = document.body.cloneNode(true);
    clone.querySelectorAll('script, style, noscript, iframe, svg, #web2ia-control-banner, #web2ia-toast').forEach(el => el.remove());

    const articleHtml = clone.innerHTML;
    const articleText = clone.textContent || '';
    const markdownBody = convertToMarkdown(clone);
    const wordCount = articleText.trim().split(/\s+/).filter(Boolean).length;

    const fullMarkdown = [
      `# ${meta.title} (Page entière)`,
      ``,
      `> **Source :** [${meta.siteName}](${meta.url})  `,
      `> **Date de capture :** ${new Date().toLocaleDateString('fr-FR')}  `,
      `> **Longueur :** ~${wordCount} mots`,
      ``,
      `---`,
      ``,
      markdownBody
    ].join('\n');

    return {
      sourceType: 'fullpage',
      title: meta.title + ' (Page entière)',
      author: meta.author,
      publishedTime: meta.publishedTime || new Date().toLocaleDateString('fr-FR'),
      siteName: meta.siteName,
      url: meta.url,
      excerpt: meta.excerpt,
      wordCount,
      readingTime: Math.max(1, Math.ceil(wordCount / 200)),
      html: articleHtml,
      markdown: fullMarkdown,
      markdownBody,
      textContent: articleText
    };
  }

  // Toast feedback helper
  function showToast(message, icon = '✓') {
    const existing = document.getElementById('web2ia-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'web2ia-toast';
    const iconSpan = document.createElement('span');
    iconSpan.style.fontSize = '16px';
    iconSpan.textContent = icon;
    const msgSpan = document.createElement('span');
    msgSpan.textContent = message;
    toast.appendChild(iconSpan);
    toast.appendChild(document.createTextNode(' '));
    toast.appendChild(msgSpan);
    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  }

  // Clean banner and highlight overlays
  function cleanModeUI() {
    if (bannerElement) {
      bannerElement.remove();
      bannerElement = null;
    }
    if (hoveredElement) {
      hoveredElement.classList.remove('web2ia-picker-highlight', 'web2ia-remover-highlight');
      hoveredElement = null;
    }
    document.removeEventListener('mousemove', onMouseMove, true);
    document.removeEventListener('click', onElementClick, true);
    document.removeEventListener('keydown', onKeyDown, true);
    currentMode = null;
  }

  // Mouse move handler for highlighting
  function onMouseMove(e) {
    if (!currentMode) return;
    const target = e.target;
    if (!target || target.closest('#web2ia-control-banner') || target.closest('#web2ia-toast')) return;

    if (hoveredElement && hoveredElement !== target) {
      hoveredElement.classList.remove('web2ia-picker-highlight', 'web2ia-remover-highlight');
    }

    hoveredElement = target;
    const className = currentMode === 'picker' ? 'web2ia-picker-highlight' : 'web2ia-remover-highlight';
    hoveredElement.classList.add(className);
  }

  // Keydown handler (Escape cancels)
  function onKeyDown(e) {
    if (e.key === 'Escape') {
      const mode = currentMode;
      cleanModeUI();
      showToast(mode === 'remover' ? 'Mode suppression terminé' : 'Sélection annulée', '✕');
    }
  }

  // Click handler for picker and remover
  function onElementClick(e) {
    if (!currentMode) return;
    const target = e.target;
    if (target.closest('#web2ia-control-banner') || target.closest('#web2ia-toast')) return;

    e.preventDefault();
    e.stopPropagation();

    if (currentMode === 'remover') {
      // Element Remover
      target.classList.add('web2ia-element-removing');
      setTimeout(() => {
        target.remove();
        showToast('Élément supprimé ! Continuez ou appuyez sur Échap.', '🗑️');
      }, 200);
      return;
    }

    if (currentMode === 'picker') {
      // Element Picker
      const selectedNode = target;
      cleanModeUI();

      const meta = extractPageMetadata();
      const clone = selectedNode.cloneNode(true);
      clone.querySelectorAll('script, style, noscript, iframe, svg, button').forEach(el => el.remove());

      const html = clone.innerHTML;
      const textContent = clone.textContent || '';
      const markdownBody = convertToMarkdown(clone);
      const wordCount = textContent.trim().split(/\s+/).filter(Boolean).length;

      const fullMarkdown = [
        `# Extrait : ${meta.title}`,
        ``,
        `> **Source :** [${meta.siteName}](${meta.url})  `,
        `> **Date :** ${new Date().toLocaleDateString('fr-FR')}  `,
        `> **Longueur :** ~${wordCount} mots`,
        ``,
        `---`,
        ``,
        markdownBody
      ].join('\n');

      const data = {
        sourceType: 'element',
        title: `Extrait - ${meta.title}`,
        author: meta.author,
        publishedTime: meta.publishedTime || new Date().toLocaleDateString('fr-FR'),
        siteName: meta.siteName,
        url: meta.url,
        excerpt: textContent.slice(0, 150),
        wordCount,
        readingTime: Math.max(1, Math.ceil(wordCount / 200)),
        html,
        markdown: fullMarkdown,
        markdownBody,
        textContent
      };

      // Store as last selected element in browser/chrome.storage.local (Promise-safe for Firefox)
      Promise.resolve(api.storage.local.set({ lastExtractedElement: data }))
        .then(() => {
          showToast("Élément capturé ! Utilisez le panneau latéral pour l'ajouter au dossier.", '🎯');
        })
        .catch((err) => {
          console.warn('[Web2AI] Failed to save picked element:', err);
        });
    }
  }

  // Start Element Picker Mode
  function startElementPicker() {
    cleanModeUI();
    currentMode = 'picker';

    bannerElement = document.createElement('div');
    bannerElement.id = 'web2ia-control-banner';
    bannerElement.className = 'picker-mode';
    const textSpan = document.createElement('span');
    textSpan.className = 'banner-text';
    textSpan.appendChild(document.createTextNode('🎯 '));
    const strong = document.createElement('strong');
    strong.textContent = 'Mode sélection :';
    textSpan.appendChild(strong);
    textSpan.appendChild(document.createTextNode(' Cliquez sur la section à extraire'));
    const kbdSpan = document.createElement('span');
    kbdSpan.className = 'banner-kbd';
    kbdSpan.textContent = 'Échap pour quitter';
    const closeBtn = document.createElement('button');
    closeBtn.className = 'banner-btn';
    closeBtn.id = 'web2ia-banner-close';
    closeBtn.type = 'button';
    closeBtn.textContent = 'Annuler';
    bannerElement.append(textSpan, kbdSpan, closeBtn);
    document.body.appendChild(bannerElement);

    closeBtn.addEventListener('click', () => {
      cleanModeUI();
      showToast('Sélection annulée', '✕');
    });

    document.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('click', onElementClick, true);
    document.addEventListener('keydown', onKeyDown, true);
  }

  // Start Element Remover Mode
  function startElementRemover() {
    cleanModeUI();
    currentMode = 'remover';

    bannerElement = document.createElement('div');
    bannerElement.id = 'web2ia-control-banner';
    bannerElement.className = 'remover-mode';
    const textSpan = document.createElement('span');
    textSpan.className = 'banner-text';
    textSpan.appendChild(document.createTextNode('🧹 '));
    const strong = document.createElement('strong');
    strong.textContent = 'Mode gomme :';
    textSpan.appendChild(strong);
    textSpan.appendChild(document.createTextNode(' Cliquez sur les bannières, pubs ou menus à retirer'));
    const kbdSpan = document.createElement('span');
    kbdSpan.className = 'banner-kbd';
    kbdSpan.textContent = 'Échap';
    const doneBtn = document.createElement('button');
    doneBtn.className = 'banner-btn banner-btn-primary';
    doneBtn.id = 'web2ia-banner-done';
    doneBtn.type = 'button';
    doneBtn.textContent = 'Terminer';
    bannerElement.append(textSpan, kbdSpan, doneBtn);
    document.body.appendChild(bannerElement);

    doneBtn.addEventListener('click', () => {
      cleanModeUI();
      showToast('Nettoyage terminé ! Vous pouvez capturer la page.', '✓');
    });

    document.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('click', onElementClick, true);
    document.addEventListener('keydown', onKeyDown, true);
  }

  // Message Listener for Sidebar and Background
  api.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (!request || typeof request !== 'object') {
      return false;
    }

    if (request.action === 'ping') {
      sendResponse({ ok: true });
      return false;
    }

    if (request.action === 'get_page_context') {
      try {
        const yt = window.__web2iaYouTube;
        const isYouTube = Boolean(yt && yt.isYouTubeVideoPage());
        const ytInfo = isYouTube ? yt.extractVideoMetadata(request.playerDetails || null) : null;
        sendResponse({ success: true, isYouTube, ytInfo });
      } catch (err) {
        sendResponse({ success: false, isYouTube: false, error: err.message });
      }
      return false;
    }

    if (request.action === 'extract_article') {
      try {
        const data = extractArticleContent();
        sendResponse({ success: true, data });
      } catch (err) {
        console.error('[Web2IA] Extract article error:', err);
        sendResponse({ success: false, error: err.message });
      }
      return false;
    }

    if (request.action === 'extract_full_page') {
      try {
        const data = extractFullPageContent();
        sendResponse({ success: true, data });
      } catch (err) {
        console.error('[Web2IA] Extract full page error:', err);
        sendResponse({ success: false, error: err.message });
      }
      return false;
    }

    if (request.action === 'extract_youtube_comments') {
      (async () => {
        try {
          if (!window.__web2iaYouTube) throw new Error('Extracteur YouTube non chargé');
          const data = await window.__web2iaYouTube.loadAndExtractComments(request.options || {});
          sendResponse({ success: true, data });
        } catch (err) {
          console.error('[Web2IA] YouTube comments error:', err);
          sendResponse({ success: false, error: err.message });
        }
      })();
      return true;
    }

    if (request.action === 'extract_youtube_subtitles') {
      (async () => {
        try {
          if (!window.__web2iaYouTube) throw new Error('Extracteur YouTube non chargé');
          const data = await window.__web2iaYouTube.extractSubtitles(request.options || {});
          if (data && data.error) {
            sendResponse({ success: false, error: data.error, noSubtitles: Boolean(data.noSubtitles) });
          } else {
            sendResponse({ success: true, data });
          }
        } catch (err) {
          console.error('[Web2IA] YouTube subtitles error:', err);
          sendResponse({ success: false, error: err.message });
        }
      })();
      return true;
    }

    if (request.action === 'extract_youtube_full') {
      (async () => {
        try {
          if (!window.__web2iaYouTube) throw new Error('Extracteur YouTube non chargé');
          const data = await window.__web2iaYouTube.extractYouTubeFull(request.options || {});
          sendResponse({ success: true, data });
        } catch (err) {
          console.error('[Web2IA] YouTube full extract error:', err);
          sendResponse({ success: false, error: err.message });
        }
      })();
      return true;
    }

    if (request.action === 'abort_youtube_extraction') {
      window.__web2iaYouTube?.abort();
      sendResponse({ success: true });
      return false;
    }

    if (request.action === 'start_element_picker') {
      startElementPicker();
      sendResponse({ success: true });
      return false;
    }

    if (request.action === 'start_element_remover') {
      startElementRemover();
      sendResponse({ success: true });
      return false;
    }

    if (request.action === 'show_toast') {
      showToast(request.message, request.icon || '✓');
      sendResponse({ success: true });
      return false;
    }

    return false;
  });
})();
