/**
 * Web to AI - Shared Exporter & Utilities
 * Shared across popup, manager, and print views.
 */

(() => {
  if (window.Web2AIExporter) return;

  const SOURCE_TYPES = {
    'article': { icon: '📄', label: 'Article', badgeClass: 'type-article' },
    'fullpage': { icon: '🌐', label: 'Page entière', badgeClass: 'type-fullpage' },
    'element': { icon: '🎯', label: 'Extrait', badgeClass: 'type-element' },
    'youtube-subtitles': { icon: '📝', label: 'Sous-titres YT', badgeClass: 'type-yt-subtitles' },
    'youtube-comments': { icon: '💬', label: 'Commentaires YT', badgeClass: 'type-yt-comments' },
    'youtube-full': { icon: '🎬', label: 'Vidéo YT complète', badgeClass: 'type-yt-full' }
  };

  const PROMPT_PRESETS = [
    {
      id: 'general',
      label: 'Synthèse générale (Par défaut)',
      description: 'Polyvalent : articles, documentation, notes et dossiers',
      prompt: 'Analyse les sources ci-jointes et rédige une synthèse claire, structurée et fidèle aux documents, en dégageant les points clés, les faits importants et les conclusions.'
    },
    {
      id: 'press',
      label: 'Revue de presse & Actualité',
      description: 'Synthèse journalistique, faits et enjeux',
      prompt: 'Tu es un analyste de presse expert. Rédige une synthèse d\'actualité claire, objective et percutante basée sur les sources ci-jointes en dégageant les faits clés, les points de vue et les enjeux.'
    },
    {
      id: 'research',
      label: 'Recherche & Veille technique',
      description: 'Comparaison de concepts, données et divergences',
      prompt: 'Agis comme un assistant de recherche. Compare les sources ci-jointes, extrais les concepts clés, les arguments, les données chiffrées et signale les éventuelles divergences.'
    },
    {
      id: 'youtube_comments',
      label: 'Analyse de commentaires YouTube',
      description: 'Tendances d\'opinion, arguments récurrents et critiques',
      prompt: 'Analyse les commentaires YouTube ci-joints : dégage le sentiment général, les principaux thèmes abordés, les arguments récurrents, les critiques majeures et cite les réactions les plus représentatives.'
    },
    {
      id: 'youtube_video',
      label: 'Synthèse de vidéo YouTube',
      description: 'Résumé par thèmes à partir de la transcription',
      prompt: 'À partir de la transcription et des informations de la vidéo ci-jointes, produis un résumé structuré par thèmes, les idées principales à retenir et les citations marquantes.'
    },
    {
      id: 'raw',
      label: 'Aucune consigne (Contenu brut)',
      description: 'Idéal pour NotebookLM, Claude Projects, Gemini Gems',
      prompt: ''
    },
    {
      id: 'custom',
      label: 'Consigne personnalisée',
      description: 'Rédigez votre propre instruction',
      prompt: ''
    }
  ];

  const AI_PLATFORMS = [
    { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/app' },
    { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/' },
    { id: 'claude', name: 'Claude', url: 'https://claude.ai/new' },
    { id: 'notebooklm', name: 'NotebookLM', url: 'https://notebooklm.google.com/' },
    { id: 'perplexity', name: 'Perplexity', url: 'https://www.perplexity.ai/' }
  ];

  const DEFAULT_SETTINGS = {
    paperFormat: 'A4',
    orientation: 'portrait',
    fontSize: '16px',
    promptPreset: 'general',
    customPrompt: PROMPT_PRESETS[0].prompt,
    preferredAi: 'gemini',
    ytMaxComments: 100,
    ytIncludeReplies: true,
    ytMaxRepliesPerThread: 10,
    ytIncludeTimestamps: true
  };

  function formatTrackLanguageLabel(name, kind = '') {
    const raw = String(name || 'Sous-titres').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    const isAuto = kind === 'asr' || /\([^)]*(?:auto|génér|generat)[^)]*\)/i.test(raw);
    const base = raw.replace(/\s*\([^)]*(?:auto|génér|generat)[^)]*\)/gi, '').trim() || raw;
    return isAuto ? `${base} (auto-générés)` : base;
  }

  function getSourceTypeMeta(sourceType) {
    return SOURCE_TYPES[sourceType] || SOURCE_TYPES.article;
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeFilename(title, fallback = 'Source') {
    const cleaned = (title || fallback)
      .replace(/[\\/:*?"<>|]/g, '')
      .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, '')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80);
    return cleaned || fallback;
  }

  function formatNumber(n) {
    const num = Number(n) || 0;
    try {
      return num.toLocaleString('fr-FR');
    } catch (_) {
      return String(num);
    }
  }

  function estimateTokens(wordCount, charCount = 0) {
    const w = Number(wordCount) || 0;
    if (w > 0) return Math.max(1, Math.round(w * 1.35));
    const c = Number(charCount) || 0;
    return c > 0 ? Math.max(1, Math.round(c / 4)) : 0;
  }

  function formatTokens(tokenCount) {
    const n = Number(tokenCount) || 0;
    if (n >= 1000) {
      const k = (n / 1000).toFixed(1).replace('.', ',');
      return `~${k}k tokens`;
    }
    return `~${n} tokens`;
  }

  function getPresetById(id) {
    return PROMPT_PRESETS.find(p => p.id === id) || PROMPT_PRESETS[0];
  }

  function getPlatformById(id) {
    return AI_PLATFORMS.find(p => p.id === id) || AI_PLATFORMS[0];
  }

  function getEffectivePrompt(folder, settings) {
    if (folder && typeof folder.customPrompt === 'string') {
      return folder.customPrompt.trim();
    }
    const s = settings || DEFAULT_SETTINGS;
    if (s.promptPreset === 'raw') return '';
    return (s.customPrompt !== undefined ? s.customPrompt : DEFAULT_SETTINGS.customPrompt).trim();
  }

  function buildSingleItemForAI(item, settings) {
    if (!item) return '';
    const prompt = getEffectivePrompt(null, settings);
    const md = item.markdown || item.markdownBody || '';
    if (!prompt) return md;
    return [prompt, '', '---', '', md].join('\n');
  }

  function buildUnifiedDossierMarkdown(folder, settings, includePrompt = false) {
    const items = folder?.articles || [];
    const dateStr = new Date().toLocaleDateString('fr-FR', {
      year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'
    });

    const sources = [...new Set(items.map(a => a.siteName).filter(Boolean))].join(', ') || 'Sources diverses';
    const totalWords = items.reduce((sum, a) => sum + (a.wordCount || 0), 0);
    const totalTokens = estimateTokens(totalWords);
    const effectivePrompt = includePrompt ? getEffectivePrompt(folder, settings) : '';

    const md = [
      `# 📚 DOSSIER : ${(folder?.name || 'Sans titre').toUpperCase()}`,
      ``,
      `> **Date de constitution :** ${dateStr}  `,
      `> **Volume total :** ${items.length} source(s) | ~${formatNumber(totalWords)} mots (${formatTokens(totalTokens)})  `,
      `> **Sources regroupées :** ${sources}  `,
      `> **Généré par :** Extension Web to AI`,
      ``,
      `---`,
      ``
    ];

    if (effectivePrompt) {
      md.push(`## 🤖 CONSIGNE IA`);
      md.push(``);
      md.push(effectivePrompt);
      md.push(``);
      md.push(`---`);
      md.push(``);
    }

    md.push(`## 📑 SOMMAIRE DES SOURCES`);
    md.push(``);

    items.forEach((item, idx) => {
      const typeMeta = getSourceTypeMeta(item.sourceType);
      md.push(`${idx + 1}. ${typeMeta.icon} **${item.title}**  `);
      md.push(`   *Type : ${typeMeta.label} | Source : ${item.siteName || 'Web'} | Date : ${item.publishedTime || 'N/C'} | ~${formatNumber(item.wordCount || 0)} mots*`);
    });

    md.push(``);
    md.push(`---`);
    md.push(``);

    items.forEach((item, idx) => {
      const typeMeta = getSourceTypeMeta(item.sourceType);
      md.push(`## [SOURCE ${idx + 1}/${items.length}] ${typeMeta.icon} ${item.title}`);
      md.push(``);
      md.push(`- **Type :** ${typeMeta.label}`);
      md.push(`- **Source :** [${item.siteName || 'Web'}](${item.url})`);
      if (item.author) md.push(`- **Auteur / Chaîne :** ${item.author}`);
      if (item.publishedTime) md.push(`- **Date :** ${item.publishedTime}`);
      md.push(`- **Longueur :** ~${formatNumber(item.wordCount || 0)} mots (${formatTokens(estimateTokens(item.wordCount || 0))})`);
      md.push(``);
      md.push(`### Contenu :`);
      md.push(``);
      md.push(item.markdownBody || item.markdown || item.textContent || '');
      md.push(``);
      md.push(`---`);
      md.push(``);
    });

    return md.join('\n');
  }

  function downloadFile(content, filename, mimeType = 'text/markdown;charset=utf-8') {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function sanitizeForJsPdf(text) {
    if (!text) return '';
    return String(text)
      .replace(/\u00a0/g, ' ')
      .replace(/[’‘]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[–—]/g, '-')
      .replace(/…/g, '...')
      .replace(/•/g, '-')
      .replace(/↳/g, '  ->')
      .replace(/œ/g, 'oe')
      .replace(/Œ/g, 'OE')
      .replace(/€/g, 'EUR')
      // Strip characters outside Latin-1 printable range that jsPDF Helvetica garbles
      .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
  }

  function generateDirectPdf(title, items, filename, settings) {
    const jspdfLib = window.jspdf;
    if (!jspdfLib || !jspdfLib.jsPDF) {
      throw new Error('jsPDF non disponible');
    }

    const { jsPDF } = jspdfLib;
    const s = settings || DEFAULT_SETTINGS;
    const doc = new jsPDF({
      orientation: s.orientation || 'portrait',
      unit: 'mm',
      format: (s.paperFormat || 'A4').toLowerCase()
    });

    const margin = 16;
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const maxWidth = pageWidth - margin * 2;
    let y = margin;

    const ensureSpace = (needed = 10) => {
      if (y > pageHeight - margin - needed) {
        doc.addPage();
        y = margin;
      }
    };

    // Document Title
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    const splitTitle = doc.splitTextToSize(sanitizeForJsPdf(title || 'Document Web to AI'), maxWidth);
    doc.text(splitTitle, margin, y);
    y += splitTitle.length * 7.5 + 4;

    items.forEach((item, index) => {
      if (items.length > 1) {
        ensureSpace(24);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.setTextColor(79, 70, 229);
        const typeLabel = getSourceTypeMeta(item.sourceType).label;
        const headingLines = doc.splitTextToSize(
          sanitizeForJsPdf(`Source ${index + 1} (${typeLabel}) : ${item.title}`),
          maxWidth
        );
        doc.text(headingLines, margin, y);
        y += headingLines.length * 6 + 2;
        doc.setTextColor(0, 0, 0);
      }

      // Metadata line
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9.5);
      doc.setTextColor(100, 116, 139);
      const metaParts = [
        `Source : ${item.siteName || 'Web'}`,
        item.author ? `Auteur : ${item.author}` : '',
        item.publishedTime ? `Date : ${item.publishedTime}` : ''
      ].filter(Boolean).join(' | ');
      const metaLines = doc.splitTextToSize(sanitizeForJsPdf(metaParts), maxWidth);
      doc.text(metaLines, margin, y);
      y += metaLines.length * 4.5 + 2;
      doc.setTextColor(0, 0, 0);

      // Separator
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y, pageWidth - margin, y);
      y += 6;

      // Body text
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10.5);
      const rawText = item.textContent || item.markdownBody || '';
      const paragraphs = rawText.split(/\n{2,}/);

      paragraphs.forEach(para => {
        const cleanP = sanitizeForJsPdf(para).replace(/[ \t]+/g, ' ').trim();
        if (!cleanP) return;

        const lines = doc.splitTextToSize(cleanP, maxWidth);
        lines.forEach(line => {
          ensureSpace(8);
          doc.text(line, margin, y);
          y += 5.2;
        });
        y += 2.5;
      });

      y += 6;
    });

    doc.save(filename);
  }

  window.Web2AIExporter = {
    SOURCE_TYPES,
    PROMPT_PRESETS,
    AI_PLATFORMS,
    DEFAULT_SETTINGS,
    formatTrackLanguageLabel,
    getSourceTypeMeta,
    escapeHtml,
    sanitizeFilename,
    formatNumber,
    estimateTokens,
    formatTokens,
    getPresetById,
    getPlatformById,
    getEffectivePrompt,
    buildSingleItemForAI,
    buildUnifiedDossierMarkdown,
    downloadFile,
    sanitizeForJsPdf,
    generateDirectPdf
  };
})();
