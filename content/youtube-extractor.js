/**
 * Web to AI - YouTube Extractor (v1.2.3)
 * Extracts YouTube video metadata (with duration), comments (robust sentinel auto-scroll,
 * sort mode, pinned badge, reply counts, bounded replies on all loaded threads), and clean compacted subtitles.
 */

(() => {
  if (window.__web2iaYouTube) return;

  const api = globalThis.browser ?? globalThis.chrome;

  let abortFlag = false;
  let progressBanner = null;

  const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function cleanText(str) {
    return (str || '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function isYouTubeVideoPage() {
    const host = window.location.hostname || '';
    const path = window.location.pathname || '';
    if (/(^|\.)youtube\.com$/i.test(host)) {
      if (path.startsWith('/watch') || path.startsWith('/shorts/') || path.startsWith('/live/')) {
        return true;
      }
    }
    return Boolean(document.querySelector('ytd-watch-metadata, ytd-comments#comments'));
  }

  function getVideoId() {
    try {
      const url = new URL(window.location.href);
      const v = url.searchParams.get('v');
      if (v) return v;
      const shortsMatch = url.pathname.match(/\/(?:shorts|live)\/([^/?#]+)/);
      if (shortsMatch) return shortsMatch[1];
    } catch (_) {}
    const metaEl = document.querySelector('ytd-watch-metadata[video-id]');
    return metaEl?.getAttribute('video-id') || '';
  }

  // =========================================================================
  // TIMESTAMP & DURATION HELPERS
  // =========================================================================

  // Compact transcript timestamp: [MM:SS] (< 1h) or [HH:MM:SS] (>= 1h)
  function formatCompactTimestamp(totalSeconds) {
    const secs = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    const hh = String(h).padStart(2, '0');
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  // Human duration for header: H:MM:SS (>= 1h) or MM:SS (< 1h)
  function formatVideoDuration(totalSeconds) {
    const secs = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    if (secs <= 0) return '';
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function parseTimestampToSeconds(tsStr) {
    const clean = cleanText(tsStr);
    if (!clean) return null;
    const match = clean.match(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/);
    if (!match) return null;
    if (match[3] !== undefined) {
      return parseInt(match[1], 10) * 3600 + parseInt(match[2], 10) * 60 + parseInt(match[3], 10);
    }
    return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
  }

  function parseVerboseTimestampToSeconds(str) {
    const clean = cleanText(str);
    if (!clean) return null;
    const hMatch = clean.match(/(\d+)\s*(?:heures?|hours?)\b/i);
    const mMatch = clean.match(/(\d+)\s*(?:minutes?|mins?)\b/i);
    const sMatch = clean.match(/(\d+)\s*(?:secondes?|seconds?|secs?)\b/i);
    if (!hMatch && !mMatch && !sMatch) return null;
    const h = hMatch ? parseInt(hMatch[1], 10) : 0;
    const m = mMatch ? parseInt(mMatch[1], 10) : 0;
    const s = sMatch ? parseInt(sMatch[1], 10) : 0;
    return h * 3600 + m * 60 + s;
  }

  function parseAnyTimestampToSeconds(str) {
    const numeric = parseTimestampToSeconds(str);
    if (numeric !== null) return numeric;
    return parseVerboseTimestampToSeconds(str);
  }

  function parseIso8601Duration(iso) {
    if (!iso) return 0;
    const match = String(iso).match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i);
    if (!match) return 0;
    return (parseInt(match[1] || '0', 10) * 3600) +
      (parseInt(match[2] || '0', 10) * 60) +
      parseInt(match[3] || '0', 10);
  }

  function extractVideoDuration(playerDetails = null) {
    // 1. movie_player.getPlayerResponse().videoDetails.lengthSeconds
    const fromPlayer = Number(playerDetails?.lengthSeconds);
    if (Number.isFinite(fromPlayer) && fromPlayer > 0) {
      return formatVideoDuration(fromPlayer);
    }

    // 2. HTML5 video element duration
    const videoEl = document.querySelector('video.html5-main-video, video');
    if (videoEl && Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
      return formatVideoDuration(videoEl.duration);
    }

    // 3. Player UI duration span (.ytp-time-duration)
    const uiDur = cleanText(document.querySelector('.ytp-time-duration')?.textContent || '');
    const uiSecs = parseTimestampToSeconds(uiDur);
    if (uiSecs && uiSecs > 0) {
      return formatVideoDuration(uiSecs);
    }

    // 4. Schema.org meta[itemprop="duration"]
    const metaIso = document.querySelector('meta[itemprop="duration"]')?.getAttribute('content') || '';
    const isoSecs = parseIso8601Duration(metaIso);
    if (isoSecs > 0) {
      return formatVideoDuration(isoSecs);
    }

    return '';
  }

  // Detect verbose screen-reader accessibility timestamps (FR / EN)
  const VERBOSE_TS_FR_RE = /^(?:\d+\s+heures?(?:,\s*|\s+et\s+|\s+)?)?(?:\d+\s+minutes?(?:,\s*|\s+et\s+|\s+)?)?(?:et\s+)?(?:\d+\s+secondes?)$/i;
  const VERBOSE_TS_FR_HM_RE = /^\d+\s+heures?(?:,\s*|\s+et\s+|\s+)\d+\s+minutes?$/i;
  const VERBOSE_TS_EN_RE = /^(?:\d+\s+hours?(?:,\s*|\s+and\s+|\s+)?)?(?:\d+\s+minutes?(?:,\s*|\s+and\s+|\s+)?)?(?:and\s+)?(?:\d+\s+seconds?)$/i;
  const VERBOSE_TS_EN_HM_RE = /^\d+\s+hours?(?:,\s*|\s+and\s+|\s+)\d+\s+minutes?$/i;

  // Inline removal regexes for screen-reader phrases accidentally concatenated inside segment text
  const INLINE_VERBOSE_TS_RE = /\b(?:\d+\s+heures?,?\s*(?:\d+\s+minutes?,?\s*)?(?:et\s+)?\d+\s+secondes?|\d+\s+minutes?,?\s*(?:et\s+)?\d+\s+secondes?|\d+\s+hours?,?\s*(?:\d+\s+minutes?,?\s*)?(?:and\s+)?\d+\s+seconds?|\d+\s+minutes?,?\s*(?:and\s+)?\d+\s+seconds?)\b/gi;

  function isVerboseAccessibilityTimestamp(str) {
    const s = cleanText(str);
    if (!s) return false;
    return VERBOSE_TS_FR_RE.test(s) || VERBOSE_TS_FR_HM_RE.test(s) ||
      VERBOSE_TS_EN_RE.test(s) || VERBOSE_TS_EN_HM_RE.test(s);
  }

  function cleanTranscriptSegmentText(raw) {
    if (!raw) return '';
    let s = String(raw).replace(/[\u00a0\u202f]/g, ' ').replace(/[\r\n]+/g, ' ');
    // Strip concatenated verbose accessibility timestamps
    s = s.replace(INLINE_VERBOSE_TS_RE, ' ');
    // Strip standalone short leading numeric timestamp if duplicated
    s = s.replace(/^\s*\d{1,2}:\d{2}(?::\d{2})?\s+/, '');
    s = s.replace(/\s{2,}/g, ' ').trim();
    if (isVerboseAccessibilityTimestamp(s)) return '';
    return s;
  }

  function formatTrackLanguageLabel(track) {
    if (!track) return 'Transcription YouTube';
    const raw = cleanText(track.name || track.languageCode || 'Sous-titres');
    const isAuto = track.kind === 'asr' || /\([^)]*(?:auto|génér|generat)[^)]*\)/i.test(raw);
    const base = raw.replace(/\s*\([^)]*(?:auto|génér|generat)[^)]*\)/gi, '').trim() || raw;
    return isAuto ? `${base} (auto-générés)` : base;
  }

  function extractRichText(rootEl) {
    if (!rootEl) return '';
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        return node.textContent || '';
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return '';

      const tag = node.tagName.toLowerCase();
      if (tag === 'img') {
        return node.getAttribute('alt') || '';
      }
      if (tag === 'br') {
        return '\n';
      }
      if (tag === 'script' || tag === 'style' || tag === 'svg') {
        return '';
      }
      let out = '';
      for (const child of node.childNodes) {
        out += walk(child);
      }
      return out;
    };

    const raw = walk(rootEl).replace(/[\u00a0\u202f]/g, ' ');
    return raw
      .split('\n')
      .map(line => line.replace(/[ \t]+/g, ' ').trimEnd())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function extractCommentsSortMode() {
    const selectedItem = document.querySelector(
      'ytd-comments-header-renderer #sort-menu a.iron-selected .item, ' +
      'ytd-comments-header-renderer #sort-menu [aria-selected="true"] .item'
    );
    if (selectedItem) {
      const txt = cleanText(selectedItem.textContent);
      if (txt) return txt;
    }

    const selectedAnchor = document.querySelector(
      'ytd-comments-header-renderer #sort-menu a.iron-selected, ' +
      'ytd-comments-header-renderer #sort-menu [aria-selected="true"]'
    );
    if (selectedAnchor) {
      const clone = selectedAnchor.cloneNode(true);
      clone.querySelectorAll('#subtitle, [secondary], tp-yt-paper-tooltip').forEach(el => el.remove());
      const txt = cleanText(clone.textContent);
      if (txt) return txt;
    }

    return '';
  }

  function extractVideoMetadata(playerDetails = null) {
    const videoId = playerDetails?.videoId || getVideoId();

    const rawTitle =
      playerDetails?.title ||
      document.querySelector('ytd-watch-metadata #title h1 yt-formatted-string')?.textContent ||
      document.querySelector('h1.ytd-watch-metadata')?.textContent ||
      document.querySelector('meta[name="title"]')?.content ||
      document.querySelector('meta[property="og:title"]')?.content ||
      document.title ||
      'Vidéo YouTube';

    const title = cleanText(rawTitle)
      .replace(/^\(\d+\)\s*/, '')
      .replace(/\s*-\s*YouTube$/i, '')
      .trim() || 'Vidéo YouTube';

    const channelEl =
      document.querySelector('ytd-watch-metadata ytd-channel-name #text a') ||
      document.querySelector('ytd-video-owner-renderer ytd-channel-name a') ||
      document.querySelector('ytd-channel-name a');

    const channel = cleanText(
      playerDetails?.author ||
      channelEl?.textContent ||
      document.querySelector('link[itemprop="name"]')?.getAttribute('content') ||
      ''
    );

    const channelUrl = channelEl?.href || '';

    // Views & Date: prefer exact tooltip text ("5 793 vues • 1 déc. 2026"), else join #info spans with " • "
    let baseInfoText = '';
    const tooltipInfo = cleanText(
      document.querySelector('ytd-watch-info-text tp-yt-paper-tooltip #tooltip, ytd-watch-info-text #tooltip')?.textContent || ''
    );
    if (tooltipInfo && tooltipInfo.includes('•')) {
      baseInfoText = tooltipInfo.replace(/\s*•\s*/g, ' • ');
    } else {
      const infoEl = document.querySelector('ytd-watch-info-text #info');
      if (infoEl) {
        const spanParts = Array.from(infoEl.querySelectorAll(':scope > span'))
          .map(s => cleanText(s.textContent))
          .filter(Boolean);
        if (spanParts.length > 0) {
          baseInfoText = spanParts.join(' • ');
        } else {
          const clone = infoEl.cloneNode(true);
          clone.querySelectorAll('tp-yt-paper-tooltip, #tooltip').forEach(el => el.remove());
          baseInfoText = cleanText(clone.textContent);
        }
      }
    }

    const duration = extractVideoDuration(playerDetails);
    const infoParts = [];
    if (baseInfoText) infoParts.push(baseInfoText);
    if (duration) infoParts.push(`Durée : ${duration}`);
    const infoText = infoParts.join(' • ');

    const publishedDate =
      document.querySelector('meta[itemprop="datePublished"]')?.content ||
      document.querySelector('meta[itemprop="uploadDate"]')?.content ||
      baseInfoText ||
      new Date().toLocaleDateString('fr-FR');

    // Description
    let description = '';
    if (playerDetails?.shortDescription) {
      description = playerDetails.shortDescription.trim();
    } else {
      const expandedDesc = document.querySelector('ytd-text-inline-expander#description-inline-expander #expanded yt-attributed-string');
      const snippetDesc = document.querySelector('ytd-text-inline-expander#description-inline-expander #attributed-snippet-text');
      if (expandedDesc && !expandedDesc.hasAttribute('hidden') && expandedDesc.textContent.trim()) {
        description = extractRichText(expandedDesc);
      } else if (snippetDesc && snippetDesc.textContent.trim()) {
        description = extractRichText(snippetDesc);
      } else {
        description = document.querySelector('meta[name="description"]')?.content?.trim() || '';
      }
    }

    const totalCommentsText = cleanText(
      document.querySelector('ytd-comments-header-renderer #count yt-formatted-string')?.textContent || ''
    );
    const loadedCommentsCount = getTopLevelCommentThreads().length;
    const sortMode = extractCommentsSortMode();

    const hasTranscriptButton = Boolean(
      document.querySelector(
        'ytd-video-description-transcript-section-renderer button, ' +
        'button[role="tab"][aria-label*="Transcription" i], ' +
        'button[role="tab"][aria-label*="Transcript" i], ' +
        '[target-id="engagement-panel-searchable-transcript"], ' +
        '[target-id="PAmodern_transcript_view"]'
      )
    );

    const canonicalUrl = videoId
      ? `https://www.youtube.com/watch?v=${videoId}`
      : window.location.href;

    return {
      videoId,
      title,
      channel,
      channelUrl,
      duration,
      infoText,
      publishedTime: publishedDate.includes('T') ? publishedDate.split('T')[0] : publishedDate,
      description,
      totalCommentsText,
      loadedCommentsCount,
      sortMode,
      hasTranscriptButton,
      url: canonicalUrl,
      siteName: channel ? `YouTube • ${channel}` : 'YouTube'
    };
  }

  // =========================================================================
  // FLOATING PROGRESS BANNER
  // =========================================================================
  function showProgressBanner(text) {
    if (!progressBanner) {
      progressBanner = document.createElement('div');
      progressBanner.id = 'web2ia-yt-progress';
      const dot = document.createElement('span');
      dot.className = 'yt-prog-dot';
      const txt = document.createElement('span');
      txt.className = 'yt-prog-text';
      const stopBtn = document.createElement('button');
      stopBtn.className = 'yt-prog-stop';
      stopBtn.id = 'web2ia-yt-stop-btn';
      stopBtn.type = 'button';
      stopBtn.textContent = '⏹️ Arrêter & Extraire';
      progressBanner.append(dot, txt, stopBtn);
      document.body.appendChild(progressBanner);
      stopBtn.addEventListener('click', () => {
        abortFlag = true;
        stopBtn.textContent = 'Finalisation...';
        stopBtn.disabled = true;
      });
    }
    const textEl = progressBanner.querySelector('.yt-prog-text');
    if (textEl) textEl.textContent = text;
  }

  function hideProgressBanner() {
    if (progressBanner) {
      progressBanner.remove();
      progressBanner = null;
    }
  }

  function showPageToast(message, icon = '✓') {
    const existing = document.getElementById('web2ia-toast');
    if (existing) existing.remove();
    const toast = document.createElement('div');
    toast.id = 'web2ia-toast';
    const iconSpan = document.createElement('span');
    iconSpan.style.fontSize = '16px';
    iconSpan.textContent = icon;
    const msgSpan = document.createElement('span');
    msgSpan.textContent = message;
    toast.append(iconSpan, document.createTextNode(' '), msgSpan);
    document.body.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 3500);
  }

  // =========================================================================
  // COMMENTS EXTRACTOR
  // =========================================================================
  function parseCommentNode(node) {
    if (!node) return null;
    const authorEl = node.querySelector('#author-text');
    const timeEl = node.querySelector('#published-time-text');
    const votesEl = node.querySelector('#vote-count-middle');
    const contentEl = node.querySelector('#content-text');

    const text = extractRichText(contentEl);
    if (!text) return null;

    const author = cleanText(authorEl?.textContent || 'Anonyme');
    const publishedTime = cleanText(timeEl?.textContent || '');
    const likes = cleanText(votesEl?.textContent || '') || '0';

    // Strengthened pinned comment detection
    const pinnedContainer = node.querySelector('#pinned-comment-badge');
    const isPinned = Boolean(
      pinnedContainer &&
      !pinnedContainer.hasAttribute('hidden') &&
      (
        cleanText(pinnedContainer.textContent).length > 0 ||
        pinnedContainer.querySelector('ytd-pinned-comment-badge-renderer, yt-icon, svg')
      )
    );

    const isCreator = Boolean(
      node.querySelector(
        '#author-comment-badge ytd-author-comment-badge-renderer[creator], ' +
        '#author-comment-badge [is-creator], ' +
        'ytd-author-comment-badge-renderer[creator]'
      )
    );

    const isHearted = Boolean(
      node.querySelector(
        '#creator-heart ytd-creator-heart-renderer #hearted:not([hidden]), ' +
        '#creator-heart #hearted:not([hidden])'
      )
    );

    return {
      author,
      publishedTime,
      likes,
      text,
      isPinned,
      isCreator,
      isHearted
    };
  }

  function extractThreadReplyCount(thread, extractedRepliesCount = 0) {
    const selectors = [
      '#replies #more-replies-sub-thread button',
      '#replies #more-replies button',
      '#replies #less-replies-sub-thread button',
      '#replies #less-replies button',
      '#replies .more-button button'
    ];

    for (const sel of selectors) {
      const btn = thread.querySelector(sel);
      if (!btn) continue;
      const candidate = cleanText(btn.getAttribute('aria-label') || btn.textContent || '');
      if (!candidate) continue;
      // Match counts like "24 réponses", "1 réponse", "1 234 replies", "1,2 k réponses"
      const m = candidate.match(/(\d+(?:[\s,.]\d+)?\s*[kKmM]?)\s*(?:réponses?|replies|reply)/i);
      if (m) {
        const rawLabel = cleanText(m[1]);
        const numericVal = parseInt(rawLabel.replace(/\s+/g, ''), 10);
        if (!/[kKmM]/.test(rawLabel) && Number.isFinite(numericVal)) {
          const finalCount = Math.max(numericVal, extractedRepliesCount);
          return { countNum: finalCount, label: finalCount.toLocaleString('fr-FR') };
        }
        return { countNum: Math.max(2, extractedRepliesCount), label: rawLabel };
      }
    }

    if (extractedRepliesCount > 0) {
      return { countNum: extractedRepliesCount, label: String(extractedRepliesCount) };
    }
    return { countNum: 0, label: '' };
  }

  function getTopLevelCommentThreads() {
    let candidates = Array.from(
      document.querySelectorAll('ytd-comments#comments ytd-item-section-renderer > #contents > ytd-comment-thread-renderer')
    );
    if (candidates.length === 0) {
      candidates = Array.from(document.querySelectorAll('ytd-comments#comments ytd-comment-thread-renderer'));
    }
    if (candidates.length === 0) {
      candidates = Array.from(document.querySelectorAll('ytd-comment-thread-renderer'));
    }
    // Never include nested ytd-comment-thread-renderer elements living inside #replies or another thread
    return candidates.filter(el => {
      const parent = el.parentElement;
      if (!parent) return false;
      return !parent.closest('ytd-comment-thread-renderer, ytd-comment-replies-renderer, #replies');
    });
  }

  function extractCommentsFromDOM(maxLimit = 0, maxRepliesPerThread = 10) {
    const threads = getTopLevelCommentThreads();
    const slice = maxLimit > 0 ? threads.slice(0, maxLimit) : threads;
    const results = [];
    let totalReplies = 0;

    for (const thread of slice) {
      // Strictly select ONLY the parent comment node (never descending into #replies)
      const mainNode =
        thread.querySelector(':scope > #comment-container > ytd-comment-view-model#comment') ||
        thread.querySelector(':scope > #comment-container > ytd-comment-renderer#comment') ||
        thread.querySelector(':scope > #comment-container ytd-comment-view-model') ||
        thread.querySelector(':scope > #comment-container ytd-comment-renderer') ||
        thread.querySelector(':scope > ytd-comment-view-model#comment, :scope > ytd-comment-renderer#comment');

      const mainComment = parseCommentNode(mainNode);
      if (!mainComment) continue;

      const replies = [];
      if (maxRepliesPerThread !== 0) {
        const repliesContainer = thread.querySelector(':scope > #replies');
        if (repliesContainer) {
          const rawReplyNodes = Array.from(
            repliesContainer.querySelectorAll('ytd-comment-view-model, ytd-comment-renderer')
          );
          const seenKeys = new Set();
          for (const rNode of rawReplyNodes) {
            if (rNode === mainNode) continue;
            if (maxRepliesPerThread > 0 && replies.length >= maxRepliesPerThread) break;
            const parsedReply = parseCommentNode(rNode);
            if (!parsedReply) continue;
            const dedupKey = `${parsedReply.author}|${parsedReply.text}`;
            if (seenKeys.has(dedupKey)) continue;
            seenKeys.add(dedupKey);
            replies.push(parsedReply);
            totalReplies++;
          }
        }
      }

      const replyInfo = extractThreadReplyCount(thread, replies.length);

      results.push({
        ...mainComment,
        replies,
        replyCountNum: replyInfo.countNum,
        replyCountLabel: replyInfo.label
      });
    }

    return { comments: results, totalReplies };
  }

  function emitProgress(phase, current, total, message) {
    showProgressBanner(message);
    try {
      Promise.resolve(api.runtime.sendMessage({
        action: 'youtube_extraction_progress',
        phase,
        current,
        total,
        message
      })).catch(() => {});
    } catch (_) {}
  }

  function findCommentsContinuationSentinel() {
    const direct = document.querySelector(
      'ytd-comments#comments ytd-item-section-renderer#sections > #contents > ytd-continuation-item-renderer'
    );
    if (direct) return direct;

    const all = Array.from(document.querySelectorAll('ytd-comments#comments ytd-continuation-item-renderer'));
    return all.find(el => !el.closest('#replies, ytd-comment-replies-renderer, ytd-comment-thread-renderer')) || null;
  }

  function isCommentsSpinnerActive(scope) {
    const root = scope || document.querySelector('ytd-comments#comments');
    if (!root) return false;
    return Boolean(
      root.querySelector('tp-yt-paper-spinner[active], tp-yt-paper-spinner-lite[active], #spinner[active], yt-ghost-comments')
    );
  }

  function waitForMoreTopLevelComments(prevCount, sentinel, baseTimeoutMs = 4800) {
    return new Promise((resolve) => {
      if (abortFlag || getTopLevelCommentThreads().length > prevCount) {
        resolve(getTopLevelCommentThreads().length);
        return;
      }

      const container =
        document.querySelector('ytd-comments#comments ytd-item-section-renderer#sections > #contents') ||
        document.querySelector('ytd-comments#comments');

      let settled = false;
      const startTime = Date.now();
      const maxExtendedMs = 9000;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (observer) observer.disconnect();
        clearInterval(pollId);
        resolve(getTopLevelCommentThreads().length);
      };

      const check = () => {
        const count = getTopLevelCommentThreads().length;
        if (abortFlag || count > prevCount) {
          finish();
          return;
        }
        const elapsed = Date.now() - startTime;
        if (elapsed >= maxExtendedMs) {
          finish();
          return;
        }
        if (elapsed >= baseTimeoutMs && !isCommentsSpinnerActive(sentinel)) {
          finish();
        }
      };

      let observer = null;
      if (container) {
        try {
          observer = new MutationObserver(() => check());
          observer.observe(container, { childList: true, subtree: false });
        } catch (_) {}
      }

      const pollId = setInterval(check, 250);
    });
  }

  function findThreadReplyToggleButton(thread) {
    const repliesContainer = thread.querySelector(':scope > #replies');
    if (!repliesContainer || repliesContainer.hasAttribute('hidden')) return null;

    // 1. Modern threaded DOM (#more-replies-sub-thread button)
    const subBtns = repliesContainer.querySelectorAll('#more-replies-sub-thread button');
    for (const btn of subBtns) {
      if (btn.closest('ytd-comment-thread-renderer') !== thread) continue;
      if (btn.offsetParent !== null && !btn.disabled) {
        return btn;
      }
    }

    // 2. Classic DOM (#expander:not([hidden]) #more-replies button / ytd-button-renderer#more-replies button)
    const classicExpander = repliesContainer.querySelector('ytd-comment-replies-renderer #expander');
    if (classicExpander && !classicExpander.hasAttribute('hidden')) {
      const classicBtn = classicExpander.querySelector('#more-replies button, ytd-button-renderer#more-replies button');
      if (classicBtn && classicBtn.offsetParent !== null && !classicBtn.disabled) {
        return classicBtn;
      }
      const headerBtn = classicExpander.querySelector('#expander-header button');
      if (headerBtn && headerBtn.offsetParent !== null && !headerBtn.disabled) {
        const lbl = cleanText(headerBtn.getAttribute('aria-label') || headerBtn.textContent || '');
        if (!/^(?:masquer|hide)/i.test(lbl) && !headerBtn.closest('#less-replies, #less-replies-sub-thread')) {
          return headerBtn;
        }
      }
    }

    return null;
  }

  function getThreadLoadedReplyNodes(thread) {
    const repliesContainer = thread.querySelector(':scope > #replies');
    if (!repliesContainer) return [];
    const mainNode = thread.querySelector(':scope > #comment-container ytd-comment-view-model, :scope > #comment-container ytd-comment-renderer');
    return Array.from(repliesContainer.querySelectorAll('ytd-comment-view-model, ytd-comment-renderer'))
      .filter(node => node !== mainNode);
  }

  function findThreadMoreRepliesContinuationButton(thread) {
    const repliesContainer = thread.querySelector(':scope > #replies');
    if (!repliesContainer) return null;
    const btns = repliesContainer.querySelectorAll('ytd-continuation-item-renderer button');
    for (const btn of btns) {
      if (btn.offsetParent !== null && !btn.disabled) {
        const lbl = cleanText(btn.getAttribute('aria-label') || btn.textContent || '');
        if (!/^(?:masquer|hide)/i.test(lbl)) {
          return btn;
        }
      }
    }
    return null;
  }

  async function waitForThreadRepliesIncrease(thread, prevCount, timeoutMs = 3000) {
    const startTime = Date.now();
    const maxExtendedMs = 4500;
    const repliesContainer = thread.querySelector(':scope > #replies');
    let nudgedSentinel = false;

    while (!abortFlag) {
      const current = getThreadLoadedReplyNodes(thread).length;
      if (current > prevCount) return current;

      const elapsed = Date.now() - startTime;
      // If YouTube rendered a lazy replies-continuation sentinel, scroll it into viewport to fire IntersectionObserver
      if (!nudgedSentinel && elapsed >= 450 && repliesContainer) {
        const replyCont = repliesContainer.querySelector('ytd-continuation-item-renderer');
        if (replyCont) {
          try { replyCont.scrollIntoView({ behavior: 'instant', block: 'center' }); } catch (_) {}
          nudgedSentinel = true;
        }
      }

      if (elapsed >= maxExtendedMs) return current;
      if (elapsed >= timeoutMs && !isCommentsSpinnerActive(repliesContainer)) {
        return current;
      }
      await sleep(150);
    }
    return getThreadLoadedReplyNodes(thread).length;
  }

  async function expandRepliesForThread(thread, maxRepliesPerThread) {
    if (abortFlag) return;

    let loaded = getThreadLoadedReplyNodes(thread).length;
    if (loaded === 0) {
      const toggleBtn = findThreadReplyToggleButton(thread);
      if (!toggleBtn) return;

      try {
        toggleBtn.scrollIntoView({ behavior: 'instant', block: 'center' });
      } catch (_) {}
      await sleep(80);
      if (abortFlag) return;

      try { toggleBtn.click(); } catch (_) { return; }
      loaded = await waitForThreadRepliesIncrease(thread, 0, 3000);
    }

    // Paginate "Show more replies" inside this thread up to maxRepliesPerThread (or all if -1)
    let safetyPages = 0;
    while (!abortFlag && safetyPages < 40 && (maxRepliesPerThread === -1 || loaded < maxRepliesPerThread)) {
      const contBtn = findThreadMoreRepliesContinuationButton(thread);
      if (!contBtn) break;

      try {
        contBtn.scrollIntoView({ behavior: 'instant', block: 'center' });
      } catch (_) {}
      await sleep(80);
      if (abortFlag) break;

      try { contBtn.click(); } catch (_) { break; }
      const newLoaded = await waitForThreadRepliesIncrease(thread, loaded, 3000);
      if (newLoaded <= loaded) break;
      loaded = newLoaded;
      safetyPages++;
    }
  }

  function buildCommentsSectionHeading(commentsCount, totalReplies, meta) {
    const totalMatch = (meta.totalCommentsText || '').match(/[\d\s\u00a0\u202f,.]+[kKmM]?/);
    const totalNum = totalMatch ? cleanText(totalMatch[0]) : '';

    let countPart = totalNum
      ? `${commentsCount} sur ${totalNum}`
      : `${commentsCount} commentaire${commentsCount > 1 ? 's' : ''}`;

    if (totalReplies > 0) {
      countPart += `, + ${totalReplies} réponse${totalReplies > 1 ? 's' : ''}`;
    }

    const sortPart = meta.sortMode ? ` — triés par : ${meta.sortMode}` : '';
    return `${countPart}${sortPart}`;
  }

  function formatCommentsOutput(meta, comments, totalReplies, includeDescription = true) {
    const mdLines = [];
    const htmlParts = [];

    if (includeDescription && meta.description) {
      const shortDesc = meta.description.length > 1500
        ? meta.description.slice(0, 1500) + '…'
        : meta.description;
      mdLines.push(`## Description de la vidéo`, ``, shortDesc, ``, `---`, ``);
      htmlParts.push(
        `<section class="yt-video-desc"><h2>Description de la vidéo</h2><p>${escapeHtml(shortDesc).replace(/\n/g, '<br>')}</p></section>`
      );
    }

    const summaryLabel = buildCommentsSectionHeading(comments.length, totalReplies, meta);

    mdLines.push(`## Commentaires (${summaryLabel})`, ``);
    htmlParts.push(`<section class="yt-comments-list"><h2>Commentaires (${escapeHtml(summaryLabel)})</h2>`);

    if (comments.length === 0) {
      const emptyMsg = 'Aucun commentaire chargé dans la page. Utilisez le bouton « Charger & Extraire » pour charger automatiquement les commentaires.';
      mdLines.push(`*${emptyMsg}*`);
      htmlParts.push(`<p><em>${escapeHtml(emptyMsg)}</em></p>`);
    } else {
      comments.forEach((c, idx) => {
        const badges = [];
        const htmlBadges = [];
        if (c.isPinned) {
          badges.push('📌 Épinglé');
          htmlBadges.push('<span class="yt-badge yt-badge-pinned">📌 Épinglé</span>');
        }
        if (c.isCreator) {
          badges.push('🎬 Créateur');
          htmlBadges.push('<span class="yt-badge yt-badge-creator">🎬 Créateur</span>');
        }
        if (c.isHearted) {
          badges.push('❤️ Aimé par le créateur');
          htmlBadges.push('<span class="yt-badge yt-badge-heart">❤️ Aimé</span>');
        }

        const replyCountPart = c.replyCountNum > 0
          ? `💬 ${c.replyCountLabel} réponse${c.replyCountNum > 1 ? 's' : ''}`
          : '';

        const metaBits = [
          c.publishedTime,
          c.likes && c.likes !== '0' ? `👍 ${c.likes}` : '',
          replyCountPart,
          ...badges
        ].filter(Boolean).join(' • ');

        mdLines.push(`### ${idx + 1}. ${c.author}${metaBits ? ` *(${metaBits})*` : ''}`);
        mdLines.push(c.text);
        mdLines.push(``);

        htmlParts.push(`<div class="yt-comment">`);
        htmlParts.push(
          `<div class="yt-comment-header">` +
          `<strong>${idx + 1}. ${escapeHtml(c.author)}</strong>` +
          (c.publishedTime ? ` <span class="yt-comment-meta">${escapeHtml(c.publishedTime)}</span>` : '') +
          (c.likes && c.likes !== '0' ? ` <span class="yt-comment-likes">👍 ${escapeHtml(c.likes)}</span>` : '') +
          (replyCountPart ? ` <span class="yt-comment-likes">${escapeHtml(replyCountPart)}</span>` : '') +
          (htmlBadges.length ? ` ${htmlBadges.join(' ')}` : '') +
          `</div>`
        );
        htmlParts.push(`<div class="yt-comment-body">${escapeHtml(c.text).replace(/\n/g, '<br>')}</div>`);

        if (c.replies && c.replies.length > 0) {
          htmlParts.push(`<div class="yt-replies-wrap">`);
          c.replies.forEach(r => {
            const rBits = [
              r.publishedTime,
              r.likes && r.likes !== '0' ? `👍 ${r.likes}` : '',
              r.isCreator ? '🎬 Créateur' : ''
            ].filter(Boolean).join(' • ');

            const quotedBody = r.text.split('\n').map(l => `> ${l}`).join('\n');
            mdLines.push(`> **↳ ${r.author}**${rBits ? ` *(${rBits})*` : ''}  `);
            mdLines.push(quotedBody);
            mdLines.push(``);

            htmlParts.push(
              `<div class="yt-reply">` +
              `<div class="yt-comment-header"><strong>↳ ${escapeHtml(r.author)}</strong>` +
              (r.publishedTime ? ` <span class="yt-comment-meta">${escapeHtml(r.publishedTime)}</span>` : '') +
              (r.likes && r.likes !== '0' ? ` <span class="yt-comment-likes">👍 ${escapeHtml(r.likes)}</span>` : '') +
              (r.isCreator ? ` <span class="yt-badge yt-badge-creator">🎬 Créateur</span>` : '') +
              `</div>` +
              `<div class="yt-comment-body">${escapeHtml(r.text).replace(/\n/g, '<br>')}</div>` +
              `</div>`
            );
          });
          htmlParts.push(`</div>`);
        }

        htmlParts.push(`</div>`);
      });
    }

    htmlParts.push(`</section>`);

    const markdownBody = mdLines.join('\n').trim();
    const html = htmlParts.join('\n');
    const textContent = comments.map((c, i) => {
      const head = `${i + 1}. ${c.author}: ${c.text}`;
      const reps = (c.replies || []).map(r => `   -> ${r.author}: ${r.text}`).join('\n');
      return reps ? `${head}\n${reps}` : head;
    }).join('\n\n');

    return { markdownBody, html, textContent, summaryLabel };
  }

  async function loadAndExtractComments(options = {}) {
    abortFlag = false;
    const maxComments = options.maxComments !== undefined ? Number(options.maxComments) : 0;
    const includeReplies = options.includeReplies !== undefined ? Boolean(options.includeReplies) : true;
    const maxRepliesPerThread = options.maxRepliesPerThread !== undefined ? Number(options.maxRepliesPerThread) : 10;
    const expandVisibleReplies = Boolean(options.expandVisibleReplies);
    const playerDetails = options.playerDetails || null;
    const saveAsLast = options.saveAsLast !== false;

    const targetLimit = maxComments === -1 ? Infinity : maxComments;
    const shouldScroll = maxComments !== 0;
    const shouldExpandReplies = includeReplies && (shouldScroll || expandVisibleReplies);

    if (shouldScroll || shouldExpandReplies) {
      const initialScrollY = window.scrollY;
      try {
        // 1. Robust auto-scroll for YouTube lazy-loading (sentinel-based)
        if (shouldScroll) {
          emitProgress('comments', 0, targetLimit === Infinity ? 0 : targetLimit, '💬 Localisation de la section commentaires...');

          const commentsAnchor = document.querySelector('ytd-comments#comments');
          if (commentsAnchor) {
            commentsAnchor.scrollIntoView({ behavior: 'instant', block: 'start' });
            window.scrollBy(0, 120);
          } else {
            window.scrollTo(0, 650);
          }

          // Wait up to 5s for the first batch of top-level comments
          for (let i = 0; i < 20 && !abortFlag; i++) {
            if (getTopLevelCommentThreads().length > 0) break;
            if (i % 4 === 3) window.scrollBy(0, 250);
            await sleep(250);
          }

          let currentCount = getTopLevelCommentThreads().length;
          let stagnantAttempts = 0;
          const limitLabel = targetLimit === Infinity ? 'tous' : String(targetLimit);

          while (!abortFlag && currentCount < targetLimit) {
            emitProgress(
              'comments',
              currentCount,
              targetLimit === Infinity ? 0 : targetLimit,
              `Chargement commentaires : ${currentCount} / ${limitLabel}...`
            );

            let sentinel = findCommentsContinuationSentinel();
            if (!sentinel) {
              // Brief re-check in case YouTube is swapping the sentinel node
              await sleep(500);
              sentinel = findCommentsContinuationSentinel();
              if (!sentinel) break;
            }

            if (stagnantAttempts > 0) {
              // Nudge up then back to sentinel to force IntersectionObserver re-entry
              window.scrollBy(0, -300);
              await sleep(150);
            }

            try {
              sentinel.scrollIntoView({ behavior: 'instant', block: 'center' });
              window.scrollBy(0, 200);
            } catch (_) {
              window.scrollTo(0, document.documentElement.scrollHeight);
            }

            const newCount = await waitForMoreTopLevelComments(currentCount, sentinel, 4800);
            if (newCount > currentCount) {
              currentCount = newCount;
              stagnantAttempts = 0;
            } else {
              stagnantAttempts++;
              if (stagnantAttempts >= 3) break;
            }
          }
        }

        // 2. Expand replies on ALL loaded parent threads (in small concurrent batches of 4)
        if (shouldExpandReplies && !abortFlag) {
          const allThreads = getTopLevelCommentThreads();
          const targetThreads = targetLimit === Infinity
            ? allThreads
            : allThreads.slice(0, targetLimit || allThreads.length);

          // Identify all parent threads that actually have a reply button or already-loaded replies
          const threadsWithReplies = targetThreads.filter(t =>
            Boolean(findThreadReplyToggleButton(t)) || getThreadLoadedReplyNodes(t).length > 0
          );

          const totalWithReplies = threadsWithReplies.length;
          if (totalWithReplies > 0) {
            const batchSize = 4;
            for (let i = 0; i < totalWithReplies && !abortFlag; i += batchSize) {
              const batch = threadsWithReplies.slice(i, i + batchSize);
              emitProgress(
                'replies',
                i,
                totalWithReplies,
                `Réponses : ${Math.min(i + batch.length, totalWithReplies)} / ${totalWithReplies} fils...`
              );

              // Scroll the first thread of the batch into view, then expand all 4 concurrently
              try {
                batch[0].scrollIntoView({ behavior: 'instant', block: 'start' });
              } catch (_) {}

              await Promise.all(
                batch.map(thread => expandRepliesForThread(thread, maxRepliesPerThread))
              );

              if (!abortFlag && i + batchSize < totalWithReplies) {
                await sleep(200);
              }
            }
          }
        }

        emitProgress('finalizing', 1, 1, 'Finalisation et formatage Markdown...');
      } finally {
        window.scrollTo(0, initialScrollY);
        hideProgressBanner();
      }
    }

    const meta = extractVideoMetadata(playerDetails);
    const effectiveReplyCap = includeReplies ? maxRepliesPerThread : 0;
    const { comments, totalReplies } = extractCommentsFromDOM(
      targetLimit === Infinity ? 0 : targetLimit,
      effectiveReplyCap
    );
    const formatted = formatCommentsOutput(meta, comments, totalReplies, true);

    const wordCount = formatted.textContent.trim().split(/\s+/).filter(Boolean).length;
    const fullMarkdown = [
      `# 💬 Commentaires YouTube : ${meta.title}`,
      ``,
      `> **Chaîne :** ${meta.channel || 'YouTube'}  `,
      `> **Source :** [YouTube](${meta.url})  `,
      meta.infoText ? `> **Infos vidéo :** ${meta.infoText}  ` : '',
      `> **Extraction :** ${formatted.summaryLabel}  `,
      `> **Longueur :** ~${wordCount} mots`,
      ``,
      `---`,
      ``,
      formatted.markdownBody
    ].filter(Boolean).join('\n');

    const data = {
      sourceType: 'youtube-comments',
      title: `Commentaires - ${meta.title}`,
      author: meta.channel,
      publishedTime: meta.publishedTime,
      siteName: meta.siteName,
      url: meta.url,
      excerpt: `${formatted.summaryLabel}${comments[0] ? ' — ' + comments[0].author + ' : ' + comments[0].text.slice(0, 90) : ''}`,
      wordCount,
      readingTime: Math.max(1, Math.ceil(wordCount / 200)),
      html: formatted.html,
      markdown: fullMarkdown,
      markdownBody: formatted.markdownBody,
      textContent: formatted.textContent,
      meta: {
        videoId: meta.videoId,
        channel: meta.channel,
        commentCount: comments.length,
        replyCount: totalReplies,
        sortMode: meta.sortMode,
        totalCommentsText: meta.totalCommentsText
      }
    };

    if ((shouldScroll || shouldExpandReplies) && saveAsLast) {
      try {
        Promise.resolve(api.storage.local.set({ lastExtractedElement: data })).catch(() => {});
      } catch (_) {}
      showPageToast(
        `${comments.length} commentaire(s)${totalReplies ? ` + ${totalReplies} réponse(s)` : ''} extraits !`,
        '💬'
      );
    }

    return data;
  }

  // =========================================================================
  // SUBTITLES / TRANSCRIPT EXTRACTOR (3-TIER WATERFALL)
  // =========================================================================
  function decodeHtmlEntities(str) {
    if (!str) return '';
    try {
      const parsed = new DOMParser().parseFromString(String(str), 'text/html');
      return parsed.documentElement?.textContent || '';
    } catch (_) {
      return String(str);
    }
  }

  function parseCaptionPayload(rawText) {
    if (!rawText || !rawText.trim()) return [];
    const trimmed = rawText.trim();

    // 1. JSON3 format
    if (trimmed.startsWith('{')) {
      try {
        const json = JSON.parse(trimmed);
        if (Array.isArray(json.events)) {
          const segments = [];
          for (const ev of json.events) {
            if (!Array.isArray(ev.segs)) continue;
            const raw = ev.segs.map(s => s.utf8 || '').join('');
            const text = cleanTranscriptSegmentText(raw);
            if (!text) continue;
            const startSec = (ev.tStartMs || 0) / 1000;
            segments.push({
              startSec,
              time: formatCompactTimestamp(startSec),
              text
            });
          }
          if (segments.length > 0) return segments;
        }
      } catch (_) {}
    }

    // 2. XML format (<transcript><text start="..."> or <timedtext><body><p t="...">)
    try {
      const parser = new DOMParser();
      const xml = parser.parseFromString(trimmed, 'text/xml');
      const textNodes = xml.querySelectorAll('text');
      if (textNodes.length > 0) {
        const segments = [];
        textNodes.forEach(node => {
          const startSec = parseFloat(node.getAttribute('start') || '0');
          const text = cleanTranscriptSegmentText(decodeHtmlEntities(node.textContent || ''));
          if (text) {
            segments.push({ startSec, time: formatCompactTimestamp(startSec), text });
          }
        });
        if (segments.length > 0) return segments;
      }

      const pNodes = xml.querySelectorAll('p');
      if (pNodes.length > 0) {
        const segments = [];
        pNodes.forEach(node => {
          const tMs = parseFloat(node.getAttribute('t') || '0');
          const startSec = tMs / 1000;
          const sNodes = node.querySelectorAll('s');
          const raw = sNodes.length > 0
            ? Array.from(sNodes).map(s => s.textContent || '').join('')
            : (node.textContent || '');
          const text = cleanTranscriptSegmentText(decodeHtmlEntities(raw));
          if (text) {
            segments.push({ startSec, time: formatCompactTimestamp(startSec), text });
          }
        });
        if (segments.length > 0) return segments;
      }
    } catch (_) {}

    return [];
  }

  function pickBestTrack(tracks, selectedLang = '') {
    if (!Array.isArray(tracks) || tracks.length === 0) return null;
    if (selectedLang) {
      const exact = tracks.find(t => t.vssId === selectedLang || t.languageCode === selectedLang);
      if (exact) return exact;
    }
    const pageLang = (document.documentElement.lang || 'fr').slice(0, 2).toLowerCase();
    return (
      tracks.find(t => t.kind !== 'asr' && t.languageCode?.toLowerCase().startsWith(pageLang)) ||
      tracks.find(t => t.kind !== 'asr' && t.languageCode?.toLowerCase().startsWith('fr')) ||
      tracks.find(t => t.kind !== 'asr') ||
      tracks.find(t => t.languageCode?.toLowerCase().startsWith(pageLang)) ||
      tracks.find(t => t.languageCode?.toLowerCase().startsWith('fr')) ||
      tracks[0]
    );
  }

  async function fetchTrackSegments(track) {
    if (!track || !track.baseUrl) return [];
    const urls = [
      track.baseUrl.includes('fmt=') ? track.baseUrl : `${track.baseUrl}&fmt=json3`,
      track.baseUrl
    ];
    for (const url of urls) {
      try {
        const res = await fetch(url, { credentials: 'include' });
        if (!res.ok) continue;
        const body = await res.text();
        if (body && body.trim().length > 0) {
          const segs = parseCaptionPayload(body);
          if (segs.length > 0) return segs;
        }
      } catch (_) {}
    }
    return [];
  }

  function extractJsonObjectAfterMarker(html, marker) {
    const idx = html.indexOf(marker);
    if (idx === -1) return null;
    const start = html.indexOf('{', idx + marker.length);
    if (start === -1) return null;

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < html.length; i++) {
      const ch = html[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
      } else {
        if (ch === '"') {
          inString = true;
        } else if (ch === '{') {
          depth++;
        } else if (ch === '}') {
          depth--;
          if (depth === 0) {
            try {
              return JSON.parse(html.slice(start, i + 1));
            } catch (_) {
              return null;
            }
          }
        }
      }
    }
    return null;
  }

  async function fetchTracksFromWatchHtml() {
    try {
      const res = await fetch(window.location.href, { credentials: 'include' });
      if (!res.ok) return [];
      const html = await res.text();
      const pr = extractJsonObjectAfterMarker(html, 'ytInitialPlayerResponse =') ||
        extractJsonObjectAfterMarker(html, 'ytInitialPlayerResponse=');
      const rawTracks = pr?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
      return rawTracks.map(t => ({
        languageCode: t.languageCode || '',
        vssId: t.vssId || t.languageCode || '',
        name: t.name?.simpleText || t.name?.runs?.map(r => r.text).join('') || t.languageCode || 'Sous-titres',
        baseUrl: t.baseUrl || '',
        kind: t.kind || ''
      }));
    } catch (_) {
      return [];
    }
  }

  function isHiddenOrScreenReaderNode(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return true;
    const cls = typeof el.className === 'string' ? el.className : '';
    if (/(?:visually-hidden|sr-only|screen-reader|yt-spec-touch-feedback)/i.test(cls)) return true;
    if (el.tagName.toLowerCase() === 'tp-yt-paper-tooltip') return true;
    try {
      const cs = window.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return true;
      if (cs.position === 'absolute' && (cs.width === '1px' || cs.height === '1px')) return true;
    } catch (_) {}
    return false;
  }

  // Extract timestamp in seconds from a transcript segment DOM node WITHOUT skipping aria-hidden="true"
  function extractSegmentTimestampSeconds(node) {
    if (!node) return null;

    // 1. Internal numeric data attributes if present
    for (const attr of ['data-start-time', 'start-ms', 'data-timestamp']) {
      const val = node.getAttribute?.(attr);
      if (val !== null && val !== undefined && val !== '') {
        const num = Number(val);
        if (Number.isFinite(num)) {
          return attr === 'start-ms' ? num / 1000 : num;
        }
        const parsed = parseAnyTimestampToSeconds(val);
        if (parsed !== null) return parsed;
      }
    }

    // 2. Explicit timestamp elements (.segment-timestamp, [class*="timestamp" i]) — ignore aria-hidden!
    const tsEls = node.querySelectorAll('.segment-timestamp, [class*="timestamp" i]');
    for (const el of tsEls) {
      const sec = parseAnyTimestampToSeconds(el.textContent || '');
      if (sec !== null) return sec;
      const aria = el.getAttribute('aria-label');
      if (aria) {
        const ariaSec = parseAnyTimestampToSeconds(aria);
        if (ariaSec !== null) return ariaSec;
      }
    }

    // 3. Any short numeric timestamp descendant (even if aria-hidden="true")
    const exactNumRe = /^\d{1,2}:\d{2}(?::\d{2})?$/;
    const allNodes = node.querySelectorAll('span, div, button');
    for (const el of allNodes) {
      if (el.children.length > 0) continue;
      const txt = cleanText(el.textContent);
      if (exactNumRe.test(txt)) {
        const sec = parseTimestampToSeconds(txt);
        if (sec !== null) return sec;
      }
    }

    // 4. Fallback: aria-label on node or child button, or verbose FR/EN accessibility text
    const ariaCandidates = [
      node.getAttribute?.('aria-label'),
      node.querySelector('button[aria-label], [role="button"][aria-label]')?.getAttribute('aria-label')
    ].filter(Boolean);

    for (const label of ariaCandidates) {
      const sec = parseAnyTimestampToSeconds(label);
      if (sec !== null) return sec;
    }

    for (const el of allNodes) {
      if (el.children.length > 0) continue;
      const txt = cleanText(el.textContent);
      if (txt && isVerboseAccessibilityTimestamp(txt)) {
        const sec = parseVerboseTimestampToSeconds(txt);
        if (sec !== null) return sec;
      }
    }

    return null;
  }

  function readTranscriptFromDOM() {
    const segments = [];
    const tsRegex = /^\d{1,2}:\d{2}(?::\d{2})?$/;

    // 1. Classic YouTube transcript renderer
    const classicNodes = document.querySelectorAll('ytd-transcript-segment-renderer');
    if (classicNodes.length > 0) {
      classicNodes.forEach(node => {
        const sec = extractSegmentTimestampSeconds(node);
        const textNode = node.querySelector('.segment-text');
        if (!textNode) return;
        const clone = textNode.cloneNode(true);
        clone.querySelectorAll('.segment-timestamp, [class*="timestamp" i], .yt-visually-hidden, .sr-only, [hidden], tp-yt-paper-tooltip').forEach(el => el.remove());
        const text = cleanTranscriptSegmentText(clone.textContent || '');
        if (!text) return;
        const startSec = sec !== null ? sec : 0;
        segments.push({
          startSec,
          time: formatCompactTimestamp(startSec),
          text
        });
      });
      if (segments.length > 0) return segments;
    }

    // 2. Modern YouTube transcript panel (PAmodern_transcript_view / transcript-segment-view-model)
    const modernNodes = document.querySelectorAll(
      'transcript-segment-view-model, ' +
      '[target-id="PAmodern_transcript_view"] [class*="transcript-segment" i], ' +
      '[target-id="engagement-panel-searchable-transcript"] ytd-transcript-segment-renderer'
    );
    if (modernNodes.length > 0) {
      modernNodes.forEach(node => {
        const sec = extractSegmentTimestampSeconds(node);
        let text = '';

        // Prefer explicit text container outside timestamp wrapper
        const explicitTextEl = node.querySelector(
          '[class*="snippet" i], .segment-text, yt-formatted-string[class*="text" i], [role="text"]'
        );
        if (explicitTextEl && !explicitTextEl.closest('[class*="timestamp" i]')) {
          const clone = explicitTextEl.cloneNode(true);
          clone.querySelectorAll('[class*="timestamp" i], .yt-visually-hidden, .sr-only, [hidden], tp-yt-paper-tooltip').forEach(el => el.remove());
          text = cleanTranscriptSegmentText(clone.textContent || '');
        }

        // Fallback: collect visible non-timestamp leaf elements
        if (!text) {
          const textParts = [];
          const leafEls = Array.from(node.querySelectorAll('span, div')).filter(el => el.children.length === 0);
          for (const el of leafEls) {
            if (el.closest('[class*="timestamp" i], .segment-timestamp, .yt-visually-hidden, .sr-only, [hidden], tp-yt-paper-tooltip')) {
              continue;
            }
            if (isHiddenOrScreenReaderNode(el)) continue;
            const txt = cleanText(el.textContent);
            if (!txt || tsRegex.test(txt) || isVerboseAccessibilityTimestamp(txt)) continue;
            textParts.push(txt);
          }
          text = cleanTranscriptSegmentText(textParts.join(' '));
        }

        if (!text) return;
        const startSec = sec !== null ? sec : 0;
        segments.push({
          startSec,
          time: formatCompactTimestamp(startSec),
          text
        });
      });
      if (segments.length > 0) return segments;
    }

    // 3. Resilient fallback inside either transcript panel container
    const panels = document.querySelectorAll(
      '[target-id="PAmodern_transcript_view"], [target-id="engagement-panel-searchable-transcript"]'
    );
    for (const panel of panels) {
      const buttons = panel.querySelectorAll('button, [role="button"]');
      buttons.forEach(btn => {
        const sec = extractSegmentTimestampSeconds(btn);
        const raw = (btn.innerText || btn.textContent || '').trim();
        const lines = raw
          .split(/\n+/)
          .map(l => cleanText(l))
          .filter(l => l && !tsRegex.test(l) && !isVerboseAccessibilityTimestamp(l));
        const text = cleanTranscriptSegmentText(lines.join(' '));
        if (text && sec !== null) {
          segments.push({
            startSec: sec,
            time: formatCompactTimestamp(sec),
            text
          });
        }
      });
      if (segments.length > 0) return segments;
    }

    return [];
  }

  async function extractTranscriptFromNativePanel() {
    let segs = readTranscriptFromDOM();
    if (segs.length > 0) return segs;

    const descExpander = document.querySelector('ytd-text-inline-expander#description-inline-expander');
    if (descExpander && !descExpander.hasAttribute('is-expanded')) {
      const expandBtn = descExpander.querySelector('#expand, tp-yt-paper-button#expand');
      if (expandBtn) {
        try { expandBtn.click(); } catch (_) {}
        await sleep(450);
      }
    }

    const transcriptBtn =
      document.querySelector('ytd-video-description-transcript-section-renderer button') ||
      document.querySelector('button[role="tab"][aria-label*="Transcription" i]') ||
      document.querySelector('button[role="tab"][aria-label*="Transcript" i]');

    if (!transcriptBtn) return [];

    try { transcriptBtn.click(); } catch (_) {}

    for (let i = 0; i < 20; i++) {
      await sleep(250);
      segs = readTranscriptFromDOM();
      if (segs.length > 0) return segs;
    }

    return [];
  }

  // Group segments into fluid 30-45s paragraphs (or 6-8 segments) with ONE compact timestamp at start
  function groupTranscriptSegments(segments, includeTimestamps = true) {
    if (!segments || segments.length === 0) {
      return { mdBody: '', htmlBody: '', plainText: '', cleanPlainText: '' };
    }

    const cleanedSegments = segments
      .map(seg => ({
        startSec: Number.isFinite(seg.startSec) ? seg.startSec : (parseTimestampToSeconds(seg.time) ?? 0),
        time: formatCompactTimestamp(Number.isFinite(seg.startSec) ? seg.startSec : (parseTimestampToSeconds(seg.time) ?? 0)),
        text: cleanTranscriptSegmentText(seg.text)
      }))
      .filter(seg => seg.text.length > 0);

    if (cleanedSegments.length === 0) {
      return { mdBody: '', htmlBody: '', plainText: '', cleanPlainText: '' };
    }

    const hasRealTimestamps = cleanedSegments.some((s, i) => i > 0 && s.startSec > cleanedSegments[0].startSec);

    if (includeTimestamps) {
      const blocks = [];
      let current = null;

      for (const seg of cleanedSegments) {
        if (!current) {
          current = {
            startSec: seg.startSec,
            time: seg.time,
            texts: [seg.text],
            count: 1
          };
          continue;
        }

        const elapsed = seg.startSec - current.startSec;
        const lastText = current.texts[current.texts.length - 1] || '';
        const endsSentence = /[.!?…]$/.test(lastText);

        let shouldBreak = false;
        if (hasRealTimestamps) {
          // 30-45 second paragraphs (break early at 28s+ on sentence end, hard break at 45s or 10 segments)
          if (elapsed >= 45 || current.count >= 10) {
            shouldBreak = true;
          } else if (elapsed >= 35) {
            shouldBreak = true;
          } else if (elapsed >= 28 && endsSentence) {
            shouldBreak = true;
          }
        } else {
          // Fallback: 6-8 segments per paragraph
          if (current.count >= 8 || (current.count >= 6 && endsSentence)) {
            shouldBreak = true;
          }
        }

        if (shouldBreak) {
          blocks.push({
            time: current.time,
            text: current.texts.join(' ').replace(/\s{2,}/g, ' ').trim()
          });
          current = {
            startSec: seg.startSec,
            time: seg.time,
            texts: [seg.text],
            count: 1
          };
        } else {
          current.texts.push(seg.text);
          current.count++;
        }
      }

      if (current) {
        blocks.push({
          time: current.time,
          text: current.texts.join(' ').replace(/\s{2,}/g, ' ').trim()
        });
      }

      const mdBody = blocks.map(b => `**[${b.time}]** ${b.text}`).join('\n\n');
      const htmlBody = `<div class="yt-transcript">\n` +
        blocks.map(b =>
          `<p class="yt-transcript-line"><span class="yt-timestamp">[${escapeHtml(b.time)}]</span> ${escapeHtml(b.text)}</p>`
        ).join('\n') +
        `\n</div>`;
      const plainText = blocks.map(b => `[${b.time}] ${b.text}`).join('\n\n');
      const cleanPlainText = blocks.map(b => b.text).join('\n\n');
      return { mdBody, htmlBody, plainText, cleanPlainText };
    }

    // Flowing paragraphs without timestamps (~480-650 chars)
    const paragraphs = [];
    let buf = '';
    for (const seg of cleanedSegments) {
      buf = buf ? `${buf} ${seg.text}` : seg.text;
      if (buf.length >= 480 && /[.!?…]$/.test(buf)) {
        paragraphs.push(buf.replace(/\s{2,}/g, ' ').trim());
        buf = '';
      } else if (buf.length >= 650) {
        paragraphs.push(buf.replace(/\s{2,}/g, ' ').trim());
        buf = '';
      }
    }
    if (buf) paragraphs.push(buf.replace(/\s{2,}/g, ' ').trim());

    const mdBody = paragraphs.join('\n\n');
    const htmlBody = `<div class="yt-transcript">\n` +
      paragraphs.map(p => `<p>${escapeHtml(p)}</p>`).join('\n') +
      `\n</div>`;
    const plainText = paragraphs.join('\n\n');
    return { mdBody, htmlBody, plainText, cleanPlainText: plainText };
  }

  async function extractSubtitles(options = {}) {
    const includeTimestamps = options.includeTimestamps !== false;
    const selectedLang = options.selectedLang || '';
    const playerDetails = options.playerDetails || null;
    const meta = extractVideoMetadata(playerDetails);

    let segments = [];
    let usedTrack = null;
    let method = '';

    // Tier 1a: Pre-fetched caption payload from MAIN world
    if (options.prefetchedPayload) {
      segments = parseCaptionPayload(options.prefetchedPayload);
      if (segments.length > 0) {
        usedTrack = pickBestTrack(options.tracks || [], selectedLang);
        method = 'main-world';
      }
    }

    // Tier 1b: Tracks from MAIN world fetched via content script
    if (segments.length === 0 && Array.isArray(options.tracks) && options.tracks.length > 0) {
      usedTrack = pickBestTrack(options.tracks, selectedLang);
      if (usedTrack) {
        segments = await fetchTrackSegments(usedTrack);
        if (segments.length > 0) method = 'caption-tracks';
      }
    }

    // Tier 2: Fetch watch page HTML for fresh ytInitialPlayerResponse
    if (segments.length === 0) {
      const htmlTracks = await fetchTracksFromWatchHtml();
      if (htmlTracks.length > 0) {
        usedTrack = pickBestTrack(htmlTracks, selectedLang);
        if (usedTrack) {
          segments = await fetchTrackSegments(usedTrack);
          if (segments.length > 0) method = 'watch-html';
        }
      }
    }

    // Tier 3: Native YouTube Transcript Panel DOM fallback
    if (segments.length === 0) {
      segments = await extractTranscriptFromNativePanel();
      if (segments.length > 0) {
        // If tracks metadata existed, still preserve track language label
        if (!usedTrack && Array.isArray(options.tracks) && options.tracks.length > 0) {
          usedTrack = pickBestTrack(options.tracks, selectedLang);
        }
        method = 'native-panel';
      }
    }

    if (segments.length === 0) {
      return {
        error: 'Aucun sous-titre ni transcription disponible pour cette vidéo.',
        noSubtitles: true
      };
    }

    const grouped = groupTranscriptSegments(segments, includeTimestamps);
    const langLabel = formatTrackLanguageLabel(usedTrack);

    const descSectionMd = meta.description
      ? `## Description de la vidéo\n\n${meta.description.slice(0, 1500)}${meta.description.length > 1500 ? '…' : ''}\n\n---\n\n`
      : '';
    const descSectionHtml = meta.description
      ? `<section class="yt-video-desc"><h2>Description de la vidéo</h2><p>${escapeHtml(meta.description.slice(0, 1500))}${meta.description.length > 1500 ? '…' : ''}</p></section>`
      : '';

    const markdownBody = `${descSectionMd}## Transcription (${langLabel})\n\n${grouped.mdBody}`;
    const html = `${descSectionHtml}<section><h2>Transcription (${escapeHtml(langLabel)})</h2>${grouped.htmlBody}</section>`;

    // Recalculate word count AFTER cleaning & compacting timestamps (useful text only)
    const wordCount = grouped.cleanPlainText.trim().split(/\s+/).filter(Boolean).length;

    const fullMarkdown = [
      `# 📝 Transcription YouTube : ${meta.title}`,
      ``,
      `> **Chaîne :** ${meta.channel || 'YouTube'}  `,
      `> **Source :** [YouTube](${meta.url})  `,
      meta.infoText ? `> **Infos vidéo :** ${meta.infoText}  ` : '',
      `> **Langue :** ${langLabel}  `,
      `> **Longueur :** ~${wordCount} mots`,
      ``,
      `---`,
      ``,
      markdownBody
    ].filter(Boolean).join('\n');

    return {
      sourceType: 'youtube-subtitles',
      title: `Transcription - ${meta.title}`,
      author: meta.channel,
      publishedTime: meta.publishedTime,
      siteName: meta.siteName,
      url: meta.url,
      excerpt: `${langLabel} • ${grouped.cleanPlainText.slice(0, 140)}...`,
      wordCount,
      readingTime: Math.max(1, Math.ceil(wordCount / 200)),
      html,
      markdown: fullMarkdown,
      markdownBody,
      textContent: grouped.plainText,
      cleanTextContent: grouped.cleanPlainText,
      meta: {
        videoId: meta.videoId,
        channel: meta.channel,
        duration: meta.duration,
        language: langLabel,
        isAutoGenerated: usedTrack?.kind === 'asr',
        segmentCount: segments.length,
        extractionMethod: method
      }
    };
  }

  // =========================================================================
  // FULL YOUTUBE VIDEO EXTRACTOR (Metadata + Subtitles + Comments)
  // =========================================================================
  async function extractYouTubeFull(options = {}) {
    const meta = extractVideoMetadata(options.playerDetails || null);
    const subResult = await extractSubtitles(options);
    const hasSubtitles = Boolean(subResult && !subResult.error);

    const commResult = await loadAndExtractComments({
      ...options,
      saveAsLast: false
    });

    const partsMd = [];
    const partsHtml = [];
    const cleanTextParts = [];

    if (meta.description) {
      const shortDesc = meta.description.length > 1500
        ? meta.description.slice(0, 1500) + '…'
        : meta.description;
      partsMd.push(`## Description de la vidéo\n\n${shortDesc}`);
      partsHtml.push(`<section class="yt-video-desc"><h2>Description de la vidéo</h2><p>${escapeHtml(shortDesc).replace(/\n/g, '<br>')}</p></section>`);
      cleanTextParts.push(shortDesc);
    }

    if (hasSubtitles) {
      const cleanSubMd = subResult.markdownBody.replace(/^## Description de la vidéo[\s\S]*?---\n\n/, '');
      partsMd.push(cleanSubMd);
      partsHtml.push(subResult.html.replace(/<section class="yt-video-desc">[\s\S]*?<\/section>/, ''));
      cleanTextParts.push(subResult.cleanTextContent || subResult.textContent);
    } else {
      partsMd.push(`## Transcription\n\n*Aucun sous-titre disponible pour cette vidéo.*`);
      partsHtml.push(`<section><h2>Transcription</h2><p><em>Aucun sous-titre disponible pour cette vidéo.</em></p></section>`);
    }

    const cleanCommMd = commResult.markdownBody.replace(/^## Description de la vidéo[\s\S]*?---\n\n/, '');
    const cleanCommHtml = commResult.html.replace(/<section class="yt-video-desc">[\s\S]*?<\/section>/, '');
    partsMd.push(cleanCommMd);
    partsHtml.push(cleanCommHtml);
    cleanTextParts.push(commResult.textContent);

    const markdownBody = partsMd.join('\n\n---\n\n');
    const html = partsHtml.join('\n<hr>\n');
    const cleanTextCombined = cleanTextParts.filter(Boolean).join('\n\n');
    const wordCount = cleanTextCombined.trim().split(/\s+/).filter(Boolean).length;

    const fullMarkdown = [
      `# 🎬 Vidéo YouTube Complète : ${meta.title}`,
      ``,
      `> **Chaîne :** ${meta.channel || 'YouTube'}  `,
      `> **Source :** [YouTube](${meta.url})  `,
      meta.infoText ? `> **Infos vidéo :** ${meta.infoText}  ` : '',
      `> **Contenu :** ${hasSubtitles ? `Transcription (${subResult.meta?.language})` : 'Sans sous-titres'} + ${commResult.meta?.commentCount || 0} commentaire(s)  `,
      `> **Longueur :** ~${wordCount} mots`,
      ``,
      `---`,
      ``,
      markdownBody
    ].filter(Boolean).join('\n');

    const data = {
      sourceType: 'youtube-full',
      title: `Vidéo complète - ${meta.title}`,
      author: meta.channel,
      publishedTime: meta.publishedTime,
      siteName: meta.siteName,
      url: meta.url,
      excerpt: `${hasSubtitles ? 'Transcription + ' : ''}${commResult.meta?.commentCount || 0} commentaire(s) • ${meta.channel}`,
      wordCount,
      readingTime: Math.max(1, Math.ceil(wordCount / 200)),
      html,
      markdown: fullMarkdown,
      markdownBody,
      textContent: cleanTextCombined,
      meta: {
        videoId: meta.videoId,
        channel: meta.channel,
        duration: meta.duration,
        hasSubtitles,
        commentCount: commResult.meta?.commentCount || 0,
        replyCount: commResult.meta?.replyCount || 0
      }
    };

    if ((options.maxComments && Number(options.maxComments) !== 0) || options.expandVisibleReplies) {
      try {
        Promise.resolve(api.storage.local.set({ lastExtractedElement: data })).catch(() => {});
      } catch (_) {}
      showPageToast(`Vidéo complète extraite (~${wordCount} mots) !`, '🎬');
    }

    return data;
  }

  function abort() {
    abortFlag = true;
  }

  window.__web2iaYouTube = {
    isYouTubeVideoPage,
    getVideoId,
    extractVideoMetadata,
    loadAndExtractComments,
    extractSubtitles,
    extractYouTubeFull,
    abort
  };
})();
