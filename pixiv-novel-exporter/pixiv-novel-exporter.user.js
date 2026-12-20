// ==UserScript==
// @name         Pixiv 小说导出与预览工具 (TXT / EPUB / HTML)
// @namespace    https://www.pixiv.net/
// @version      1.1.0
// @description  从 Pixiv 小说页面提取完整正文与元数据（支持分页、章节标题、振假名与封面图），支持沉浸式阅读/TXT预览窗口及一键导出 TXT、原生 EPUB、HTML。
// @author       Antigravity
// @match        https://www.pixiv.net/*
// @run-at       document-idle
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @connect      i.pximg.net
// ==/UserScript==

(function () {
  'use strict';

  const UI_HOST_ID = 'pxv-novel-exporter-host';
  const PREVIEW_HOST_ID = 'pxv-novel-preview-host';
  const FORMAT_STORAGE_KEY = 'pxv_novel_export_format';
  const READER_PREF_KEY = 'pxv_novel_reader_prefs';

  const novelCache = new Map();
  const coverCache = new Map();

  // ---------------- 工具函数 ----------------

  function isNovelPage() {
    return location.pathname === '/novel/show.php' && /[?&]id=\d+/.test(location.search);
  }

  function getNovelId() {
    const match = location.search.match(/[?&]id=(\d+)/);
    return match ? match[1] : '';
  }

  function sanitizeFilename(name) {
    return (name || '未命名小说')
      .replace(/[\/\\:*?"<>|\x00-\x1F]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120) || '未命名小说';
  }

  function stripInvalidXmlChars(str) {
    if (!str) return '';
    return String(str).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '');
  }

  function escapeXml(unsafe) {
    return stripInvalidXmlChars(unsafe)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function htmlToPlainText(html) {
    if (!html) return '';
    const doc = new DOMParser().parseFromString(
      String(html).replace(/<br\s*\/?>/gi, '\n'),
      'text/html'
    );
    return (doc.body.textContent || '').trim();
  }

  function getSavedFormat() {
    try {
      const saved = localStorage.getItem(FORMAT_STORAGE_KEY);
      if (saved === 'txt' || saved === 'epub' || saved === 'html') return saved;
    } catch (_) {}
    return 'epub';
  }

  function setSavedFormat(fmt) {
    try {
      localStorage.setItem(FORMAT_STORAGE_KEY, fmt);
    } catch (_) {}
  }

  // 通过 GM_xmlhttpRequest 带 Pixiv Referer 拉取封面图片（避开 i.pximg.net 403 防盗链，带内存缓存）
  function fetchCoverBytes(url) {
    if (!url) return Promise.resolve(null);
    if (coverCache.has(url)) return Promise.resolve(coverCache.get(url));
    return new Promise((resolve) => {
      if (typeof GM_xmlhttpRequest !== 'function') {
        resolve(null);
        return;
      }
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        headers: { Referer: 'https://www.pixiv.net/' },
        responseType: 'arraybuffer',
        timeout: 15000,
        onload(res) {
          if (res.status >= 200 && res.status < 300 && res.response) {
            const bytes = new Uint8Array(res.response);
            const headerMatch = (res.responseHeaders || '').match(/content-type:\s*([^\s;\r\n]+)/i);
            let mime = headerMatch ? headerMatch[1].toLowerCase() : '';
            if (!mime.startsWith('image/')) {
              if (/\.png(\?|$)/i.test(url)) mime = 'image/png';
              else if (/\.webp(\?|$)/i.test(url)) mime = 'image/webp';
              else if (/\.gif(\?|$)/i.test(url)) mime = 'image/gif';
              else mime = 'image/jpeg';
            }
            const extMap = {
              'image/png': 'png',
              'image/webp': 'webp',
              'image/gif': 'gif',
              'image/jpeg': 'jpg',
              'image/jpg': 'jpg'
            };
            const result = { bytes, mime, ext: extMap[mime] || 'jpg' };
            coverCache.set(url, result);
            resolve(result);
          } else {
            resolve(null);
          }
        },
        onerror() {
          resolve(null);
        },
        ontimeout() {
          resolve(null);
        }
      });
    });
  }

  function uint8ToBase64(bytes) {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 2000);
  }

  // ---------------- 小说数据提取 ----------------

  async function extractNovelData(forceRefresh = false) {
    const novelId = getNovelId();
    if (!novelId) {
      throw new Error('当前页面不是有效的 Pixiv 小说详情页。');
    }
    if (!forceRefresh && novelCache.has(novelId)) {
      return novelCache.get(novelId);
    }

    // 1. 优先请求 Pixiv 同源 JSON 接口（支持完整分页、章节标记、系列与标签信息）
    try {
      const resp = await fetch(`/ajax/novel/${novelId}`, { credentials: 'same-origin' });
      if (resp.ok) {
        const json = await resp.json();
        if (!json.error && json.body && typeof json.body.content === 'string') {
          const b = json.body;
          const tags = Array.isArray(b.tags?.tags)
            ? b.tags.tags.map((t) => t.tag).filter(Boolean)
            : [];
          const data = {
            novelId,
            title: (b.title || '未知标题').trim(),
            author: (b.userName || '未知作者').trim(),
            seriesTitle: b.seriesNavData?.title || '',
            seriesOrder: b.seriesNavData?.order || null,
            description: htmlToPlainText(b.description),
            tags,
            coverUrl: b.coverUrl || '',
            createDate: b.createDate || '',
            sourceUrl: `https://www.pixiv.net/novel/show.php?id=${novelId}`,
            rawContent: b.content,
            isRawMarkup: true
          };
          novelCache.set(novelId, data);
          return data;
        }
      }
    } catch (err) {
      console.warn('[Pixiv小说导出] 同源接口读取失败，回退至 DOM 提取:', err);
    }

    // 2. 回退至页面 DOM 提取
    const domData = extractFromDom(novelId);
    novelCache.set(novelId, domData);
    return domData;
  }

  function extractFromDom(novelId) {
    const pickText = (selectors, attr) => {
      for (const sel of selectors) {
        try {
          const el = document.querySelector(sel);
          if (el) {
            const val = attr ? el.getAttribute(attr) : el.textContent;
            if (val && val.trim()) return val.trim();
          }
        } catch (_) {}
      }
      return '';
    };

    const title = pickText(['h1[class^="sc-"]', 'main h1', 'h1']) || '未知标题';
    const author =
      pickText([
        'aside a[href^="/users/"]',
        'a[class^="sc-"][href^="/users/"]',
        'a[href^="/users/"]'
      ]) || '未知作者';
    const description = pickText(
      [
        'div[class^="sc-"][class*="description"]',
        'div[class*="description"]',
        'div[class*="caption"]',
        'meta[name="description"]'
      ],
      'content'
    );
    const coverUrl = pickText(
      [
        `img[alt*="${CSS.escape(title)}"]`,
        'main figure img',
        'main article img',
        'img[class*="cover"]'
      ],
      'src'
    );

    const containerSelectors = [
      'main div[id^="gtm-novel-work-scroll-main"]',
      'main div[class*="gtm-novel-work-content"]',
      'main div[class*="novel-body"]',
      'main div[class*="viewer"]',
      'main article',
      'main'
    ];
    let container = null;
    for (const sel of containerSelectors) {
      const el = document.querySelector(sel);
      if (el) {
        container = el;
        break;
      }
    }
    if (!container) {
      throw new Error('未找到小说正文容器，请确认页面已加载完成或已登录。');
    }

    const blocks = Array.from(
      container.querySelectorAll('p, div[class*="paragraph"], div[class*="text"], h2, h3')
    );
    let rawContent = '';
    if (blocks.length > 0) {
      const leafLines = [];
      for (const el of blocks) {
        const hasChild = blocks.some((other) => other !== el && el.contains(other));
        if (hasChild) continue;
        const txt = el.textContent.trim();
        if (txt) leafLines.push(txt);
      }
      rawContent = leafLines.join('\n\n');
    } else {
      rawContent = (container.textContent || '').trim();
    }

    if (!rawContent) {
      throw new Error('提取到的小说正文为空，该作品可能需要登录或权限才可查看。');
    }

    return {
      novelId,
      title,
      author,
      seriesTitle: '',
      seriesOrder: null,
      description,
      tags: [],
      coverUrl,
      createDate: '',
      sourceUrl: location.href,
      rawContent,
      isRawMarkup: false
    };
  }

  // ---------------- Pixiv 小说标记解析 ----------------

  /**
   * 将 Pixiv 原生正文解析为结构化块列表：
   * - { type: 'chapter', id, title }
   * - { type: 'hr' }
   * - { type: 'paragraph', lines: string[] } (保留内联标记以便分别渲染为纯文本或富文本 XHTML)
   */
  function parsePixivBlocks(rawContent) {
    const normalized = stripInvalidXmlChars(rawContent)
      .replace(/\r\n?/g, '\n')
      .replace(/[\u200B-\u200D\uFEFF]/g, '');

    const lines = normalized.split('\n');
    const blocks = [];
    let paraBuffer = [];
    let chapterIdx = 0;

    const flushParagraph = () => {
      if (paraBuffer.length > 0) {
        blocks.push({ type: 'paragraph', lines: paraBuffer });
        paraBuffer = [];
      }
    };

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();

      // 分页标记 [newpage]
      if (/^\[newpage\]$/i.test(trimmed)) {
        flushParagraph();
        blocks.push({ type: 'hr' });
        continue;
      }

      // 整行章节标记 [chapter:标题]
      const chapMatch = trimmed.match(/^\[chapter:(.+?)\]$/i);
      if (chapMatch) {
        flushParagraph();
        chapterIdx += 1;
        blocks.push({
          type: 'chapter',
          id: `chap-${chapterIdx}`,
          title: chapMatch[1].trim()
        });
        continue;
      }

      // 空行作为段落分隔
      if (trimmed === '') {
        flushParagraph();
        continue;
      }

      paraBuffer.push(rawLine);
    }
    flushParagraph();
    return blocks;
  }

  // 内联 Pixiv 语法 -> 纯文本
  function renderInlineTxt(line) {
    return line
      .replace(/\[chapter:(.+?)\]/gi, '【$1】')
      .replace(/\[\[rb:([^>\]]+?)\s*>\s*([^\]]+?)\]\]/g, '$1($2)')
      .replace(/\[\[jumpuri:([^>\]]+?)\s*>\s*([^\]]+?)\]\]/g, '$1 ($2)')
      .replace(/\[jump:(\d+)\]/gi, '[跳转至第$1页]')
      .replace(/\[pixivimage:(\d+)(?:-(\d+))?\]/gi, (_, id, idx) =>
        idx ? `[插图: https://www.pixiv.net/artworks/${id} #${idx}]` : `[插图: https://www.pixiv.net/artworks/${id}]`
      )
      .replace(/\[uploadedimage:(\d+)\]/gi, '[内嵌插图 #$1]');
  }

  // 内联 Pixiv 语法 -> 安全 XHTML（支持 <ruby> 振假名与超链接）
  function renderInlineXhtml(line) {
    const tokenRegex =
      /\[\[rb:([^>\]]+?)\s*>\s*([^\]]+?)\]\]|\[\[jumpuri:([^>\]]+?)\s*>\s*([^\]]+?)\]\]|\[chapter:(.+?)\]|\[pixivimage:(\d+)(?:-(\d+))?\]|\[uploadedimage:(\d+)\]|\[jump:(\d+)\]/gi;

    let result = '';
    let lastIndex = 0;
    let match;

    while ((match = tokenRegex.exec(line)) !== null) {
      if (match.index > lastIndex) {
        result += escapeXml(line.slice(lastIndex, match.index));
      }
      if (match[1] !== undefined) {
        result += `<ruby>${escapeXml(match[1].trim())}<rt>${escapeXml(match[2].trim())}</rt></ruby>`;
      } else if (match[3] !== undefined) {
        const label = escapeXml(match[3].trim());
        const rawHref = match[4].trim();
        const safeHref = /^https?:\/\//i.test(rawHref) ? escapeXml(rawHref) : '#';
        result += `<a href="${safeHref}">${label}</a>`;
      } else if (match[5] !== undefined) {
        result += `<strong>${escapeXml(match[5].trim())}</strong>`;
      } else if (match[6] !== undefined) {
        const artUrl = `https://www.pixiv.net/artworks/${match[6]}`;
        const suffix = match[7] ? ` #${match[7]}` : '';
        result += `<a href="${artUrl}">[插图 ${match[6]}${suffix}]</a>`;
      } else if (match[8] !== undefined) {
        result += `<span class="img-note">[内嵌插图 #${escapeXml(match[8])}]</span>`;
      } else if (match[9] !== undefined) {
        result += `<span class="img-note">[第 ${escapeXml(match[9])} 页]</span>`;
      }
      lastIndex = tokenRegex.lastIndex;
    }
    if (lastIndex < line.length) {
      result += escapeXml(line.slice(lastIndex));
    }
    return result;
  }

  // ---------------- 格式生成：TXT ----------------

  function buildTxtString(novel) {
    const blocks = parsePixivBlocks(novel.rawContent);
    const headerLines = [`标题：${novel.title}`, `作者：${novel.author}`];
    if (novel.seriesTitle) {
      headerLines.push(
        `系列：${novel.seriesTitle}${novel.seriesOrder ? `（第 ${novel.seriesOrder} 篇）` : ''}`
      );
    }
    if (novel.tags.length > 0) {
      headerLines.push(`标签：${novel.tags.join(' / ')}`);
    }
    headerLines.push(`来源：${novel.sourceUrl}`);

    let out = headerLines.join('\n') + '\n\n';
    if (novel.description) {
      out += `简介：\n${novel.description}\n\n`;
    }
    out += '========================================\n\n';

    const bodyParts = [];
    for (const blk of blocks) {
      if (blk.type === 'chapter') {
        bodyParts.push(`【${blk.title}】`);
      } else if (blk.type === 'hr') {
        bodyParts.push('----------------------------------------');
      } else if (blk.type === 'paragraph') {
        bodyParts.push(blk.lines.map(renderInlineTxt).join('\n'));
      }
    }
    out += bodyParts.join('\n\n') + '\n';
    return out;
  }

  function buildTxtBlob(novel) {
    const out = buildTxtString(novel);
    const encoded = new TextEncoder().encode(out);
    return new Blob([new Uint8Array([0xef, 0xbb, 0xbf]), encoded], {
      type: 'text/plain;charset=utf-8'
    });
  }

  // ---------------- 格式生成：HTML ----------------

  async function buildHtmlBlob(novel) {
    const blocks = parsePixivBlocks(novel.rawContent);
    const cover = await fetchCoverBytes(novel.coverUrl);
    const coverSrc = cover
      ? `data:${cover.mime};base64,${uint8ToBase64(cover.bytes)}`
      : novel.coverUrl
        ? escapeXml(novel.coverUrl)
        : '';

    const seriesMeta = novel.seriesTitle
      ? `<div class="meta-line">系列：${escapeXml(novel.seriesTitle)}${novel.seriesOrder ? `（第 ${novel.seriesOrder} 篇）` : ''}</div>`
      : '';
    const tagsMeta =
      novel.tags.length > 0
        ? `<div class="tags">${novel.tags.map((t) => `<span class="tag">#${escapeXml(t)}</span>`).join(' ')}</div>`
        : '';

    let bodyHtml = '';
    for (const blk of blocks) {
      if (blk.type === 'chapter') {
        bodyHtml += `    <h2 id="${blk.id}">${escapeXml(blk.title)}</h2>\n`;
      } else if (blk.type === 'hr') {
        bodyHtml += `    <hr class="page-break" />\n`;
      } else if (blk.type === 'paragraph') {
        const inner = blk.lines.map(renderInlineXhtml).join('<br />\n      ');
        bodyHtml += `    <p>${inner}</p>\n`;
      }
    }

    const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeXml(novel.title)} - ${escapeXml(novel.author)}</title>
  <style>
    body {
      font-family: "Songti SC", "SimSun", "Noto Serif CJK SC", Georgia, serif;
      line-height: 1.85;
      max-width: 780px;
      margin: 24px auto;
      padding: 24px;
      background: #fcfcfc;
      color: #222;
    }
    h1 { text-align: center; margin-bottom: 0.4em; font-size: 1.8em; }
    .meta { text-align: center; color: #555; font-size: 0.95em; margin-bottom: 1.8em; }
    .meta a { color: #0096fa; text-decoration: none; }
    .tags { margin-top: 0.6em; }
    .tag {
      display: inline-block;
      background: #eef6ff;
      color: #0078d7;
      border-radius: 4px;
      padding: 1px 7px;
      margin: 2px;
      font-size: 0.85em;
    }
    .cover { text-align: center; margin: 1.5em 0; }
    .cover img { max-width: 85%; max-height: 480px; border-radius: 6px; box-shadow: 0 2px 10px rgba(0,0,0,0.12); }
    .description {
      background: #f4f6f8;
      padding: 1em 1.4em;
      border-left: 4px solid #0096fa;
      border-radius: 4px;
      margin-bottom: 2.2em;
      font-size: 0.95em;
    }
    .content p { margin: 0 0 1.1em 0; text-align: justify; }
    .content h2 { margin: 2em 0 0.8em; padding-bottom: 0.3em; border-bottom: 1px solid #e5e5e5; font-size: 1.35em; }
    hr.page-break { border: none; border-top: 1px dashed #ccc; margin: 2em auto; width: 40%; }
  </style>
</head>
<body>
  <h1>${escapeXml(novel.title)}</h1>
  <div class="meta">
    <div>作者：${escapeXml(novel.author)}</div>
    ${seriesMeta}
    <div>来源：<a href="${escapeXml(novel.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeXml(novel.sourceUrl)}</a></div>
    ${tagsMeta}
  </div>
  ${coverSrc ? `<div class="cover"><img src="${coverSrc}" alt="封面" /></div>` : ''}
  ${novel.description ? `<div class="description"><strong>简介</strong><p>${escapeXml(novel.description).replace(/\n/g, '<br />')}</p></div>` : ''}
  <div class="content">
${bodyHtml}  </div>
</body>
</html>`;

    return new Blob([html], { type: 'text/html;charset=utf-8' });
  }

  // ---------------- 格式生成：原生 EPUB 3.0（零依赖本地打包） ----------------

  const CRC32_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  /**
   * 生成符合 EPUB 规范的 ZIP 二进制（首个条目必须为无压缩且无 Extra Field 的 mimetype）
   * @param {{ path: string, data: Uint8Array }[]} entries
   */
  function createEpubZip(entries) {
    const enc = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    const now = new Date();
    const dosTime =
      ((now.getHours() & 0x1f) << 11) |
      ((now.getMinutes() & 0x3f) << 5) |
      ((now.getSeconds() >> 1) & 0x1f);
    const dosDate =
      (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
      (((now.getMonth() + 1) & 0x0f) << 5) |
      (now.getDate() & 0x1f);

    for (const entry of entries) {
      const nameBytes = enc.encode(entry.path);
      const data = entry.data;
      const sum = crc32(data);

      // Local File Header (30 bytes + filename)
      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true); // Local file header signature
      lv.setUint16(4, 20, true); // Version needed to extract (2.0)
      lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
      lv.setUint16(8, 0, true); // Compression method: 0 (STORE)
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, sum, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true); // Extra field length MUST be 0 for mimetype
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, data);

      // Central Directory Header (46 bytes + filename)
      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true); // Version made by
      cv.setUint16(6, 20, true); // Version needed
      cv.setUint16(8, 0x0800, true); // UTF-8 flag
      cv.setUint16(10, 0, true); // STORE
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, sum, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + data.length;
    }

    const centralSize = centralParts.reduce((acc, arr) => acc + arr.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, eocd], {
      type: 'application/epub+zip'
    });
  }

  async function buildEpubBlob(novel) {
    const enc = new TextEncoder();
    const blocks = parsePixivBlocks(novel.rawContent);
    const cover = await fetchCoverBytes(novel.coverUrl);

    const chapters = blocks.filter((b) => b.type === 'chapter');
    const modifiedIso = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    const bookUid = `pixiv-novel-${novel.novelId || Date.now()}`;

    const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;

    const styleCss = `body {
  font-family: "Songti SC", "Noto Serif CJK SC", serif;
  line-height: 1.8;
  margin: 4%;
  color: #222;
}
h1 { text-align: center; font-size: 1.5em; margin-bottom: 0.4em; }
h2 { font-size: 1.25em; margin: 1.8em 0 0.8em; border-bottom: 1px solid #ddd; padding-bottom: 0.25em; }
.meta { text-align: center; color: #666; font-size: 0.9em; margin-bottom: 1.5em; }
.cover-wrap { text-align: center; margin: 1em 0; }
.cover-wrap img { max-width: 95%; max-height: 90vh; }
.desc { background: #f5f7f9; padding: 0.8em 1em; border-left: 3px solid #0096fa; margin-bottom: 1.8em; font-size: 0.92em; }
p { margin: 0 0 1em 0; text-align: justify; }
hr.page-break { border: none; border-top: 1px dashed #bbb; margin: 1.6em auto; width: 40%; }
`;

    let bodyXhtml = '';
    for (const blk of blocks) {
      if (blk.type === 'chapter') {
        bodyXhtml += `    <h2 id="${blk.id}">${escapeXml(blk.title)}</h2>\n`;
      } else if (blk.type === 'hr') {
        bodyXhtml += `    <hr class="page-break" />\n`;
      } else if (blk.type === 'paragraph') {
        const inner = blk.lines.map(renderInlineXhtml).join('<br />\n      ');
        bodyXhtml += `    <p>${inner}</p>\n`;
      }
    }

    const seriesLine = novel.seriesTitle
      ? `<div>系列：${escapeXml(novel.seriesTitle)}${novel.seriesOrder ? `（第 ${novel.seriesOrder} 篇）` : ''}</div>`
      : '';
    const tagsLine =
      novel.tags.length > 0
        ? `<div>标签：${escapeXml(novel.tags.join(' / '))}</div>`
        : '';

    const chapterXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>${escapeXml(novel.title)}</title>
  <link rel="stylesheet" type="text/css" href="style.css" />
</head>
<body>
  <h1 id="novel-top">${escapeXml(novel.title)}</h1>
  <div class="meta">
    <div>作者：${escapeXml(novel.author)}</div>
    ${seriesLine}
    ${tagsLine}
    <div>来源：<a href="${escapeXml(novel.sourceUrl)}">${escapeXml(novel.sourceUrl)}</a></div>
  </div>
  ${cover ? `<div class="cover-wrap"><img src="cover.${cover.ext}" alt="封面" /></div>` : ''}
  ${novel.description ? `<div class="desc"><strong>简介</strong><p>${escapeXml(novel.description).replace(/\n/g, '<br />')}</p></div>` : ''}
  <div class="novel-body">
${bodyXhtml}  </div>
</body>
</html>`;

    const tocItems =
      chapters.length > 0
        ? chapters
            .map((c) => `        <li><a href="chapter.xhtml#${c.id}">${escapeXml(c.title)}</a></li>`)
            .join('\n')
        : `        <li><a href="chapter.xhtml#novel-top">${escapeXml(novel.title)}</a></li>`;

    const navXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>目录</title>
  <link rel="stylesheet" type="text/css" href="style.css" />
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>目录</h1>
    <ol>
${tocItems}
    </ol>
  </nav>
</body>
</html>`;

    const subjectXml = novel.tags
      .map((t) => `    <dc:subject>${escapeXml(t)}</dc:subject>`)
      .join('\n');
    const coverManifest = cover
      ? `    <item id="cover-img" href="cover.${cover.ext}" media-type="${cover.mime}" properties="cover-image"/>`
      : '';
    const coverMeta = cover ? `    <meta name="cover" content="cover-img"/>` : '';

    const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${escapeXml(bookUid)}</dc:identifier>
    <dc:title>${escapeXml(novel.title)}</dc:title>
    <dc:creator>${escapeXml(novel.author)}</dc:creator>
    <dc:language>zh-CN</dc:language>
    <dc:source>${escapeXml(novel.sourceUrl)}</dc:source>
    ${novel.description ? `<dc:description>${escapeXml(novel.description)}</dc:description>` : ''}
${subjectXml}
    <meta property="dcterms:modified">${modifiedIso}</meta>
${coverMeta}
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="style.css" media-type="text/css"/>
    <item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/>
${coverManifest}
  </manifest>
  <spine>
    <itemref idref="chapter"/>
  </spine>
</package>`;

    const entries = [
      { path: 'mimetype', data: enc.encode('application/epub+zip') },
      { path: 'META-INF/container.xml', data: enc.encode(containerXml) },
      { path: 'OEBPS/content.opf', data: enc.encode(contentOpf) },
      { path: 'OEBPS/style.css', data: enc.encode(styleCss) },
      { path: 'OEBPS/nav.xhtml', data: enc.encode(navXhtml) },
      { path: 'OEBPS/chapter.xhtml', data: enc.encode(chapterXhtml) }
    ];
    if (cover) {
      entries.push({ path: `OEBPS/cover.${cover.ext}`, data: cover.bytes });
    }

    return createEpubZip(entries);
  }

  // ---------------- 导出调度 ----------------

  let isExporting = false;

  async function runExport(format, statusCallback) {
    if (isExporting) return;
    if (!isNovelPage()) {
      const msg = '请先打开一篇 Pixiv 小说详情页（/novel/show.php?id=...）再执行导出。';
      if (statusCallback) statusCallback(msg, true);
      else alert(msg);
      return;
    }

    isExporting = true;
    const notify = (msg, isErr = false) => {
      if (statusCallback) statusCallback(msg, isErr);
      console.log(`[Pixiv小说导出] ${msg}`);
    };

    try {
      notify('正在提取小说内容...');
      const novel = await extractNovelData();
      const baseName = sanitizeFilename(`${novel.title} - ${novel.author}`);

      if (format === 'txt') {
        notify('正在生成 TXT 文件...');
        const blob = buildTxtBlob(novel);
        triggerBlobDownload(blob, `${baseName}.txt`);
        notify(`已导出：${baseName}.txt`);
      } else if (format === 'epub') {
        notify('正在打包 EPUB 电子书...');
        const blob = await buildEpubBlob(novel);
        triggerBlobDownload(blob, `${baseName}.epub`);
        notify(`已导出：${baseName}.epub`);
      } else if (format === 'html') {
        notify('正在生成 HTML 文件...');
        const blob = await buildHtmlBlob(novel);
        triggerBlobDownload(blob, `${baseName}.html`);
        notify(`已导出：${baseName}.html`);
      } else {
        throw new Error(`未知导出格式: ${format}`);
      }
    } catch (err) {
      console.error('[Pixiv小说导出] 导出失败:', err);
      notify(`导出失败：${err.message || err}`, true);
    } finally {
      isExporting = false;
    }
  }

  // ---------------- 预览 / 阅读器模态窗口 ----------------

  function getReaderPrefs() {
    const defaults = { theme: 'auto', fontSize: 17, mode: 'rich' };
    try {
      const raw = localStorage.getItem(READER_PREF_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          theme: ['auto', 'light', 'sepia', 'dark'].includes(parsed.theme) ? parsed.theme : 'auto',
          fontSize: Math.min(26, Math.max(13, Number(parsed.fontSize) || 17)),
          mode: parsed.mode === 'txt' ? 'txt' : 'rich'
        };
      }
    } catch (_) {}
    return defaults;
  }

  function saveReaderPrefs(prefs) {
    try {
      localStorage.setItem(READER_PREF_KEY, JSON.stringify(prefs));
    } catch (_) {}
  }

  let activeEscHandler = null;
  let previousBodyOverflow = '';
  let activePreviewNovelId = '';

  function closePreviewModal() {
    const host = document.getElementById(PREVIEW_HOST_ID);
    if (host) {
      host.remove();
      document.body.style.overflow = previousBodyOverflow;
    }
    activePreviewNovelId = '';
    if (activeEscHandler) {
      window.removeEventListener('keydown', activeEscHandler, true);
      activeEscHandler = null;
    }
  }

  function countPlainChars(blocks) {
    let total = 0;
    for (const blk of blocks) {
      if (blk.type === 'chapter') {
        total += blk.title.replace(/\s+/g, '').length;
      } else if (blk.type === 'paragraph') {
        for (const line of blk.lines) {
          total += renderInlineTxt(line).replace(/\s+/g, '').length;
        }
      }
    }
    return total;
  }

  async function openPreviewModal(statusCallback) {
    if (!isNovelPage()) {
      const msg = '请先打开一篇 Pixiv 小说详情页（/novel/show.php?id=...）再打开预览。';
      if (statusCallback) statusCallback(msg, true);
      else alert(msg);
      return;
    }

    // 若已打开则先关闭重建
    closePreviewModal();

    if (statusCallback) statusCallback('正在加载预览内容...');
    let novel;
    try {
      novel = await extractNovelData();
    } catch (err) {
      if (statusCallback) statusCallback(`预览加载失败：${err.message || err}`, true);
      else alert(`预览加载失败：${err.message || err}`);
      return;
    }

    const blocks = parsePixivBlocks(novel.rawContent);
    const chapters = blocks.filter((b) => b.type === 'chapter');
    const charCount = countPlainChars(blocks);
    const txtFull = buildTxtString(novel);
    const prefs = getReaderPrefs();

    let bodyRichHtml = '';
    for (const blk of blocks) {
      if (blk.type === 'chapter') {
        bodyRichHtml += `<h2 id="pv-${blk.id}">${escapeXml(blk.title)}</h2>\n`;
      } else if (blk.type === 'hr') {
        bodyRichHtml += `<hr class="page-break" />\n`;
      } else if (blk.type === 'paragraph') {
        const inner = blk.lines.map(renderInlineXhtml).join('<br />');
        bodyRichHtml += `<p>${inner}</p>\n`;
      }
    }

    const seriesBadge = novel.seriesTitle
      ? `<span class="series-badge">${escapeXml(novel.seriesTitle)}${novel.seriesOrder ? ` · 第 ${novel.seriesOrder} 篇` : ''}</span>`
      : '';
    const tagsHtml =
      novel.tags.length > 0
        ? `<div class="tags">${novel.tags.map((t) => `<span class="tag">#${escapeXml(t)}</span>`).join('')}</div>`
        : '';
    const tocOptionsHtml =
      chapters.length > 0
        ? `<select class="tool-select" id="toc-select" title="跳转到章节">
            <option value="">目录（共 ${chapters.length} 章）</option>
            ${chapters.map((c) => `<option value="pv-${c.id}">${escapeXml(c.title)}</option>`).join('')}
           </select>`
        : '';

    const host = document.createElement('div');
    host.id = PREVIEW_HOST_ID;
    const shadow = host.attachShadow({ mode: 'open' });

    const resolveThemeClass = (t) => {
      if (t !== 'auto') return `theme-${t}`;
      const isDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      return isDark ? 'theme-dark' : 'theme-light';
    };

    shadow.innerHTML = `
      <style>
        :host {
          position: fixed;
          inset: 0;
          z-index: 2147483645;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        }
        .backdrop {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.58);
          backdrop-filter: blur(3px);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 20px;
        }
        .modal {
          width: min(920px, 96vw);
          height: min(88vh, 960px);
          border-radius: 14px;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.35);
          border: 1px solid rgba(128, 128, 128, 0.2);
          transition: background 0.2s ease, color 0.2s ease;
        }
        .modal.wide {
          width: min(1240px, 98vw);
          height: 94vh;
        }
        /* 主题配色 */
        .modal.theme-light {
          --bg: #ffffff;
          --bar-bg: #f6f7f9;
          --border: #e3e5e8;
          --text: #222222;
          --sub: #666666;
          --card: #f4f6f9;
          --btn-bg: #ffffff;
          --btn-hover: #eef2f6;
          --tag-bg: #eef6ff;
          --tag-fg: #0078d7;
        }
        .modal.theme-sepia {
          --bg: #f7f1e1;
          --bar-bg: #efe6cf;
          --border: #dfd3b6;
          --text: #3b2f20;
          --sub: #6e5d46;
          --card: #efe7d3;
          --btn-bg: #f9f4e6;
          --btn-hover: #e7dec6;
          --tag-bg: #e7dec6;
          --tag-fg: #5c4322;
        }
        .modal.theme-dark {
          --bg: #1b1c20;
          --bar-bg: #23242a;
          --border: #343640;
          --text: #e6e6e9;
          --sub: #9ea1ab;
          --card: #25272e;
          --btn-bg: #2c2e36;
          --btn-hover: #383b45;
          --tag-bg: #263445;
          --tag-fg: #66b8ff;
        }
        .modal {
          background: var(--bg);
          color: var(--text);
        }
        .toolbar {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 10px 16px;
          background: var(--bar-bg);
          border-bottom: 1px solid var(--border);
          flex-shrink: 0;
        }
        .toolbar-left, .toolbar-right {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 6px;
        }
        .title-info {
          display: flex;
          align-items: baseline;
          gap: 8px;
          margin-right: 6px;
        }
        .title-text {
          font-size: 14px;
          font-weight: 700;
          max-width: 220px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .char-count {
          font-size: 12px;
          color: var(--sub);
          white-space: nowrap;
        }
        .seg-group {
          display: inline-flex;
          border: 1px solid var(--border);
          border-radius: 7px;
          overflow: hidden;
        }
        .seg-btn {
          border: none;
          background: var(--btn-bg);
          color: var(--text);
          font-size: 12px;
          padding: 5px 10px;
          cursor: pointer;
          transition: background 0.15s ease;
        }
        .seg-btn:hover {
          background: var(--btn-hover);
        }
        .seg-btn.active {
          background: #0096fa;
          color: #fff;
          font-weight: 600;
        }
        .tool-btn, .tool-select {
          border: 1px solid var(--border);
          background: var(--btn-bg);
          color: var(--text);
          border-radius: 7px;
          font-size: 12px;
          padding: 5px 9px;
          cursor: pointer;
          transition: background 0.15s ease;
        }
        .tool-btn:hover, .tool-select:hover {
          background: var(--btn-hover);
        }
        .tool-select {
          max-width: 155px;
        }
        .tool-btn.primary {
          background: #0096fa;
          border-color: #0096fa;
          color: #fff;
          font-weight: 600;
        }
        .tool-btn.primary:hover {
          background: #007fd6;
        }
        .close-x {
          border: none;
          background: transparent;
          color: var(--sub);
          font-size: 20px;
          line-height: 1;
          padding: 2px 6px;
          cursor: pointer;
          border-radius: 6px;
        }
        .close-x:hover {
          background: var(--btn-hover);
          color: var(--text);
        }
        .scroll-area {
          flex: 1;
          overflow-y: auto;
          padding: 28px 24px 48px;
          scroll-behavior: smooth;
        }
        .reader-inner {
          max-width: 720px;
          margin: 0 auto;
        }
        .modal.wide .reader-inner {
          max-width: 920px;
        }
        /* 富文本排版样式 */
        .rich-view {
          font-family: "Songti SC", "Noto Serif CJK SC", "SimSun", Georgia, serif;
          line-height: 1.9;
        }
        .rich-view h1 {
          font-size: 1.65em;
          text-align: center;
          margin: 0 0 0.45em;
          line-height: 1.35;
        }
        .meta-block {
          text-align: center;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
          font-size: 13px;
          color: var(--sub);
          margin-bottom: 1.6em;
        }
        .meta-block a {
          color: #0096fa;
          text-decoration: none;
        }
        .series-badge {
          display: inline-block;
          margin-left: 6px;
          padding: 1px 8px;
          border-radius: 999px;
          background: var(--card);
          font-size: 12px;
        }
        .tags {
          margin-top: 8px;
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 5px;
        }
        .tag {
          background: var(--tag-bg);
          color: var(--tag-fg);
          padding: 2px 8px;
          border-radius: 4px;
          font-size: 12px;
        }
        .cover-box {
          text-align: center;
          margin: 1.2em 0 1.6em;
        }
        .cover-box img {
          max-width: 75%;
          max-height: 380px;
          border-radius: 8px;
          box-shadow: 0 4px 16px rgba(0, 0, 0, 0.16);
        }
        .desc-box {
          background: var(--card);
          border-left: 4px solid #0096fa;
          padding: 12px 16px;
          border-radius: 6px;
          margin-bottom: 2em;
          font-size: 0.92em;
          line-height: 1.7;
        }
        .desc-box strong {
          display: block;
          margin-bottom: 4px;
        }
        .novel-body p {
          margin: 0 0 1.15em 0;
          text-align: justify;
          word-break: break-word;
        }
        .novel-body h2 {
          font-size: 1.3em;
          margin: 2em 0 0.8em;
          padding-bottom: 0.3em;
          border-bottom: 1px solid var(--border);
        }
        .novel-body a {
          color: #0096fa;
        }
        .img-note {
          color: var(--sub);
          font-size: 0.9em;
        }
        hr.page-break {
          border: none;
          border-top: 1px dashed var(--border);
          margin: 2em auto;
          width: 45%;
        }
        /* TXT 纯文本预览 */
        .txt-view {
          display: none;
          white-space: pre-wrap;
          word-break: break-word;
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "PingFang SC", monospace;
          line-height: 1.75;
          background: var(--card);
          padding: 20px;
          border-radius: 8px;
          border: 1px solid var(--border);
          margin: 0;
        }
        .hidden {
          display: none !important;
        }
      </style>
      <div class="backdrop" id="backdrop">
        <div class="modal ${resolveThemeClass(prefs.theme)}" id="modal">
          <div class="toolbar">
            <div class="toolbar-left">
              <div class="title-info">
                <span class="title-text" title="${escapeXml(novel.title)}">${escapeXml(novel.title)}</span>
                <span class="char-count">约 ${charCount.toLocaleString()} 字</span>
              </div>
              <div class="seg-group" id="mode-group">
                <button class="seg-btn ${prefs.mode === 'rich' ? 'active' : ''}" data-mode="rich">排版阅读</button>
                <button class="seg-btn ${prefs.mode === 'txt' ? 'active' : ''}" data-mode="txt">TXT 预览</button>
              </div>
              ${tocOptionsHtml}
            </div>
            <div class="toolbar-right">
              <div class="seg-group" title="阅读背景主题">
                <button class="seg-btn ${prefs.theme === 'light' ? 'active' : ''}" data-theme="light">亮色</button>
                <button class="seg-btn ${prefs.theme === 'sepia' ? 'active' : ''}" data-theme="sepia">护眼</button>
                <button class="seg-btn ${prefs.theme === 'dark' ? 'active' : ''}" data-theme="dark">暗黑</button>
              </div>
              <div class="seg-group" title="字号调节">
                <button class="seg-btn" id="font-dec">A-</button>
                <button class="seg-btn" id="font-inc">A+</button>
              </div>
              <button class="tool-btn" id="wide-btn" title="切换宽屏模式">宽屏</button>
              <button class="tool-btn" id="copy-btn" title="复制纯文本全文">复制全文</button>
              <button class="tool-btn" id="newtab-btn" title="在独立新标签页中打开阅读">新标签页</button>
              <button class="tool-btn primary" id="dl-now-btn">下载 ${getSavedFormat().toUpperCase()}</button>
              <button class="close-x" id="close-x" title="关闭 (Esc)">×</button>
            </div>
          </div>
          <div class="scroll-area" id="scroll-area">
            <div class="reader-inner" id="reader-inner" style="font-size: ${prefs.fontSize}px;">
              <div class="rich-view ${prefs.mode === 'txt' ? 'hidden' : ''}" id="rich-view">
                <h1>${escapeXml(novel.title)}</h1>
                <div class="meta-block">
                  <div>
                    作者：${escapeXml(novel.author)}
                    ${seriesBadge}
                  </div>
                  ${tagsHtml}
                </div>
                <div class="cover-box hidden" id="cover-box">
                  <img id="cover-img" alt="小说封面" />
                </div>
                ${novel.description ? `<div class="desc-box"><strong>简介</strong><div>${escapeXml(novel.description).replace(/\n/g, '<br />')}</div></div>` : ''}
                <div class="novel-body">
                  ${bodyRichHtml}
                </div>
              </div>
              <pre class="txt-view" id="txt-view" style="display: ${prefs.mode === 'txt' ? 'block' : 'none'};"></pre>
            </div>
          </div>
        </div>
      </div>
    `;

    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    activePreviewNovelId = novel.novelId;
    document.body.appendChild(host);
    if (statusCallback) statusCallback('已打开预览窗口');

    const txtView = shadow.getElementById('txt-view');
    txtView.textContent = txtFull;

    // 异步加载防盗链封面图，不阻塞正文秒开
    if (novel.coverUrl) {
      fetchCoverBytes(novel.coverUrl).then((cover) => {
        if (!cover || !host.isConnected) return;
        const coverImg = shadow.getElementById('cover-img');
        const coverBox = shadow.getElementById('cover-box');
        if (coverImg && coverBox) {
          coverImg.src = `data:${cover.mime};base64,${uint8ToBase64(cover.bytes)}`;
          coverBox.classList.remove('hidden');
        }
      });
    }

    const modal = shadow.getElementById('modal');
    const backdrop = shadow.getElementById('backdrop');
    const readerInner = shadow.getElementById('reader-inner');
    const richView = shadow.getElementById('rich-view');
    const tocSelect = shadow.getElementById('toc-select');
    const copyBtn = shadow.getElementById('copy-btn');
    const newTabBtn = shadow.getElementById('newtab-btn');
    const dlNowBtn = shadow.getElementById('dl-now-btn');
    const wideBtn = shadow.getElementById('wide-btn');

    // 点击遮罩或关闭按钮关闭
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closePreviewModal();
    });
    shadow.getElementById('close-x').addEventListener('click', closePreviewModal);

    activeEscHandler = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closePreviewModal();
      }
    };
    window.addEventListener('keydown', activeEscHandler, true);

    // 视图模式切换（排版阅读 / TXT 预览）
    const modeBtns = Array.from(shadow.querySelectorAll('[data-mode]'));
    modeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        prefs.mode = btn.dataset.mode;
        saveReaderPrefs(prefs);
        modeBtns.forEach((b) => b.classList.toggle('active', b === btn));
        if (prefs.mode === 'txt') {
          richView.classList.add('hidden');
          txtView.style.display = 'block';
        } else {
          richView.classList.remove('hidden');
          txtView.style.display = 'none';
        }
      });
    });

    // 主题切换
    const themeBtns = Array.from(shadow.querySelectorAll('[data-theme]'));
    themeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        prefs.theme = btn.dataset.theme;
        saveReaderPrefs(prefs);
        themeBtns.forEach((b) => b.classList.toggle('active', b === btn));
        modal.classList.remove('theme-light', 'theme-sepia', 'theme-dark');
        modal.classList.add(`theme-${prefs.theme}`);
      });
    });

    // 字号调节
    shadow.getElementById('font-dec').addEventListener('click', () => {
      prefs.fontSize = Math.max(13, prefs.fontSize - 1);
      readerInner.style.fontSize = `${prefs.fontSize}px`;
      saveReaderPrefs(prefs);
    });
    shadow.getElementById('font-inc').addEventListener('click', () => {
      prefs.fontSize = Math.min(26, prefs.fontSize + 1);
      readerInner.style.fontSize = `${prefs.fontSize}px`;
      saveReaderPrefs(prefs);
    });

    // 宽屏切换
    wideBtn.addEventListener('click', () => {
      const isWide = modal.classList.toggle('wide');
      wideBtn.textContent = isWide ? '标准宽' : '宽屏';
    });

    // 章节目录跳转
    if (tocSelect) {
      tocSelect.addEventListener('change', () => {
        const targetId = tocSelect.value;
        if (!targetId) return;
        if (prefs.mode === 'txt') {
          // 自动切回排版模式定位章节
          shadow.querySelector('[data-mode="rich"]').click();
        }
        const targetEl = shadow.getElementById(targetId);
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        tocSelect.value = '';
      });
    }

    // 复制全文
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(txtFull);
        copyBtn.textContent = '已复制 ✓';
        setTimeout(() => {
          copyBtn.textContent = '复制全文';
        }, 1800);
      } catch (_) {
        // 降级复制
        const ta = document.createElement('textarea');
        ta.value = txtFull;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        copyBtn.textContent = '已复制 ✓';
        setTimeout(() => {
          copyBtn.textContent = '复制全文';
        }, 1800);
      }
    });

    // 新标签页独立打开
    newTabBtn.addEventListener('click', async () => {
      newTabBtn.disabled = true;
      newTabBtn.textContent = '生成中...';
      try {
        const htmlBlob = await buildHtmlBlob(novel);
        const blobUrl = URL.createObjectURL(htmlBlob);
        window.open(blobUrl, '_blank', 'noopener');
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
      } finally {
        newTabBtn.disabled = false;
        newTabBtn.textContent = '新标签页';
      }
    });

    // 预览窗内直接下载
    dlNowBtn.addEventListener('click', async () => {
      const fmt = getSavedFormat();
      dlNowBtn.disabled = true;
      dlNowBtn.textContent = '打包中...';
      await runExport(fmt);
      dlNowBtn.disabled = false;
      dlNowBtn.textContent = `下载 ${fmt.toUpperCase()}`;
    });
  }

  // ---------------- 页面悬浮导出面板（Shadow DOM 隔离样式） ----------------

  function ensureFloatingUi() {
    const existing = document.getElementById(UI_HOST_ID);
    if (!isNovelPage()) {
      if (existing) existing.style.display = 'none';
      closePreviewModal();
      return;
    }
    if (activePreviewNovelId && activePreviewNovelId !== getNovelId()) {
      closePreviewModal();
    }
    if (existing) {
      existing.style.display = 'block';
      return;
    }
    if (!document.body) return;

    const host = document.createElement('div');
    host.id = UI_HOST_ID;
    const shadow = host.attachShadow({ mode: 'open' });

    const initialFmt = getSavedFormat();
    shadow.innerHTML = `
      <style>
        :host {
          position: fixed;
          right: 20px;
          bottom: 24px;
          z-index: 2147483640;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        }
        .fab {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 9px 14px;
          border-radius: 999px;
          border: none;
          background: #0096fa;
          color: #fff;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          box-shadow: 0 4px 14px rgba(0, 150, 250, 0.36);
          transition: transform 0.15s ease, background 0.2s ease;
        }
        .fab:hover {
          background: #007fd6;
          transform: translateY(-1px);
        }
        .panel {
          display: none;
          width: 240px;
          margin-bottom: 10px;
          padding: 14px;
          border-radius: 12px;
          background: rgba(255, 255, 255, 0.98);
          color: #1f1f1f;
          box-shadow: 0 8px 28px rgba(0, 0, 0, 0.18);
          border: 1px solid rgba(0, 0, 0, 0.08);
        }
        .panel.open {
          display: block;
        }
        @media (prefers-color-scheme: dark) {
          .panel {
            background: rgba(31, 31, 35, 0.98);
            color: #f0f0f0;
            border-color: rgba(255, 255, 255, 0.12);
          }
          .fmt-btn {
            background: #2c2c32 !important;
            color: #ddd !important;
            border-color: #3e3e46 !important;
          }
          .fmt-btn.active {
            background: #0096fa !important;
            color: #fff !important;
            border-color: #0096fa !important;
          }
        }
        .header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 10px;
          font-size: 14px;
          font-weight: 600;
        }
        .close-btn {
          background: transparent;
          border: none;
          color: #888;
          font-size: 16px;
          cursor: pointer;
          padding: 0 4px;
          line-height: 1;
        }
        .formats {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 6px;
          margin-bottom: 12px;
        }
        .fmt-btn {
          padding: 6px 0;
          border-radius: 6px;
          border: 1px solid #dcdcdc;
          background: #f5f6f7;
          color: #333;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.15s ease;
        }
        .fmt-btn.active {
          background: #0096fa;
          color: #fff;
          border-color: #0096fa;
        }
        .action-row {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        }
        .pv-btn {
          width: 100%;
          padding: 8px 10px;
          border-radius: 8px;
          border: 1px solid #0096fa;
          background: transparent;
          color: #0096fa;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: background 0.15s ease, opacity 0.2s ease;
        }
        .pv-btn:hover {
          background: rgba(0, 150, 250, 0.1);
        }
        .pv-btn:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
        .dl-btn {
          width: 100%;
          padding: 8px 10px;
          border-radius: 8px;
          border: none;
          background: #0096fa;
          color: #fff;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: background 0.2s ease, opacity 0.2s ease;
        }
        .dl-btn:hover {
          background: #007fd6;
        }
        .dl-btn:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
        .status {
          margin-top: 8px;
          font-size: 12px;
          line-height: 1.4;
          color: #666;
          word-break: break-all;
          min-height: 16px;
        }
        .status.err {
          color: #e53935;
        }
      </style>
      <div class="panel" id="panel">
        <div class="header">
          <span>Pixiv 小说导出</span>
          <button class="close-btn" id="close-btn" title="收起">×</button>
        </div>
        <div class="formats" id="formats">
          <button class="fmt-btn ${initialFmt === 'epub' ? 'active' : ''}" data-fmt="epub">EPUB</button>
          <button class="fmt-btn ${initialFmt === 'txt' ? 'active' : ''}" data-fmt="txt">TXT</button>
          <button class="fmt-btn ${initialFmt === 'html' ? 'active' : ''}" data-fmt="html">HTML</button>
        </div>
        <div class="action-row">
          <button class="pv-btn" id="pv-btn">预览 / 阅读</button>
          <button class="dl-btn" id="dl-btn">提取下载</button>
        </div>
        <div class="status" id="status">可先预览正文，或选择格式直接下载</div>
      </div>
      <button class="fab" id="fab" title="预览或导出当前 Pixiv 小说">
        <span>小说预览 / 导出</span>
      </button>
    `;

    document.body.appendChild(host);

    let currentFmt = initialFmt;
    const panel = shadow.getElementById('panel');
    const fab = shadow.getElementById('fab');
    const closeBtn = shadow.getElementById('close-btn');
    const pvBtn = shadow.getElementById('pv-btn');
    const dlBtn = shadow.getElementById('dl-btn');
    const statusEl = shadow.getElementById('status');
    const fmtButtons = Array.from(shadow.querySelectorAll('.fmt-btn'));

    fab.addEventListener('click', () => {
      panel.classList.toggle('open');
    });
    closeBtn.addEventListener('click', () => {
      panel.classList.remove('open');
    });

    fmtButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        currentFmt = btn.dataset.fmt;
        setSavedFormat(currentFmt);
        fmtButtons.forEach((b) => b.classList.toggle('active', b === btn));
        const previewDlBtn = document.getElementById(PREVIEW_HOST_ID)?.shadowRoot?.getElementById('dl-now-btn');
        if (previewDlBtn) {
          previewDlBtn.textContent = `下载 ${currentFmt.toUpperCase()}`;
        }
      });
    });

    pvBtn.addEventListener('click', async () => {
      pvBtn.disabled = true;
      pvBtn.textContent = '加载中...';
      await openPreviewModal((msg, isErr) => {
        statusEl.textContent = msg;
        statusEl.className = isErr ? 'status err' : 'status';
      });
      pvBtn.disabled = false;
      pvBtn.textContent = '预览 / 阅读';
    });

    dlBtn.addEventListener('click', async () => {
      dlBtn.disabled = true;
      dlBtn.textContent = '处理中...';
      await runExport(currentFmt, (msg, isErr) => {
        statusEl.textContent = msg;
        statusEl.className = isErr ? 'status err' : 'status';
      });
      dlBtn.disabled = false;
      dlBtn.textContent = '提取下载';
    });
  }

  // ---------------- 油猴菜单 & SPA 路由监听 ----------------

  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('预览 / 阅读当前小说', () => openPreviewModal());
    GM_registerMenuCommand('导出当前小说为 EPUB', () => runExport('epub'));
    GM_registerMenuCommand('导出当前小说为 TXT', () => runExport('txt'));
    GM_registerMenuCommand('导出当前小说为 HTML', () => runExport('html'));
  }

  function hookHistoryEvents() {
    const rawPush = history.pushState;
    const rawReplace = history.replaceState;
    history.pushState = function (...args) {
      const ret = rawPush.apply(this, args);
      setTimeout(ensureFloatingUi, 80);
      return ret;
    };
    history.replaceState = function (...args) {
      const ret = rawReplace.apply(this, args);
      setTimeout(ensureFloatingUi, 80);
      return ret;
    };
    window.addEventListener('popstate', () => setTimeout(ensureFloatingUi, 80));
  }

  hookHistoryEvents();
  ensureFloatingUi();

  // 兜底监听 Pixiv SPA 延迟挂载
  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      ensureFloatingUi();
    }
  }, 800);
})();
