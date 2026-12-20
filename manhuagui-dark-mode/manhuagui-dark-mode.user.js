// ==UserScript==
// @name         看漫画 (Manhuagui) 暗黑模式
// @namespace    https://tw.manhuagui.com/
// @version      1.1.0
// @description  为看漫画 (manhuagui.com) 首页、更新页、详情页、分类页、排行榜、搜索页适配护眼暗黑模式，不修改漫画具体话数阅读页；移除详情页右侧推荐侧栏并将相关漫画改为默认折叠。
// @author       Antigravity
// @match        https://tw.manhuagui.com/*
// @match        https://www.manhuagui.com/*
// @match        http://tw.manhuagui.com/*
// @match        http://www.manhuagui.com/*
// @exclude      *://tw.manhuagui.com/comic/*/*.html*
// @exclude      *://www.manhuagui.com/comic/*/*.html*
// @run-at       document-start
// @grant        GM_registerMenuCommand
// ==/UserScript==

(function () {
  'use strict';

  // 双重保险：排除具体话数阅读页 (/comic/<漫画ID>/<章节ID>.html)
  if (/^\/comic\/\d+\/\d+\.html/i.test(location.pathname)) {
    return;
  }

  const STORAGE_KEY = 'mhg_dark_mode_enabled';
  const DARK_STYLE_ID = 'mhg-dark-mode-style';
  const LAYOUT_STYLE_ID = 'mhg-layout-enhance-style';

  function isDarkEnabled() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved === null ? true : saved === '1';
    } catch (_) {
      return true;
    }
  }

  function setDarkEnabled(enabled) {
    try {
      localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
    } catch (_) {
      // ignore storage errors
    }
  }

  // 详情页结构优化（无论日间/夜间模式均生效）
  const LAYOUT_CSS = `
    /* 移除详情页右侧两个推荐侧栏（最近更新漫畫、最新上架漫畫） */
    .w998.bc .w250 .recent {
      display: none !important;
    }

    /* 相关漫画栏：默认折叠，可点击标题展开/收起 */
    .book-similar {
      height: auto !important;
      overflow: hidden !important;
    }

    .book-similar > h3 {
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
      height: auto !important;
      line-height: 22px !important;
      padding: 8px 12px !important;
      text-indent: 0 !important;
      cursor: pointer !important;
      user-select: none !important;
    }

    .book-similar:not(.mhg-expanded) > h3 {
      border-bottom: none !important;
    }

    .book-similar:not(.mhg-expanded) .similar-list {
      display: none !important;
    }

    .book-similar.mhg-expanded .similar-list {
      display: block !important;
      overflow: hidden !important;
      padding-top: 8px !important;
      padding-bottom: 8px !important;
    }

    .mhg-similar-toggle {
      flex-shrink: 0;
      margin-left: 12px;
      font-size: 12px;
      font-weight: normal;
      opacity: 0.85;
    }
  `;

  const DARK_CSS = `
    :root {
      color-scheme: dark;
      --mhg-bg-page: #121316;
      --mhg-bg-surface: #1b1d22;
      --mhg-bg-elevated: #23262d;
      --mhg-bg-hover: #2c303a;
      --mhg-bg-input: #15171c;
      --mhg-border: #2e323c;
      --mhg-border-strong: #3e4452;
      --mhg-text-primary: #e4e6eb;
      --mhg-text-secondary: #adb3be;
      --mhg-text-muted: #7d8590;
      --mhg-accent: #ff7a3d;
      --mhg-accent-hover: #ff9866;
      --mhg-accent-bg: #362218;
      --mhg-link-blue: #6cb4ff;
      --mhg-danger: #ff6b6b;
    }

    /* ================= 全局基础 ================= */
    html,
    body {
      background-color: var(--mhg-bg-page) !important;
      color: var(--mhg-text-primary) !important;
    }

    a {
      color: var(--mhg-text-primary);
    }

    a:hover {
      color: var(--mhg-accent-hover) !important;
    }

    legend,
    h1, h2, h3, h4, h5, h6 {
      color: var(--mhg-text-primary) !important;
    }

    input,
    textarea,
    select {
      background-color: var(--mhg-bg-input) !important;
      color: var(--mhg-text-primary) !important;
      border-color: var(--mhg-border-strong) !important;
    }

    input::placeholder,
    textarea::placeholder {
      color: var(--mhg-text-muted) !important;
    }

    .cDGray,
    .cGray {
      color: var(--mhg-text-secondary) !important;
    }

    .cBlack {
      color: var(--mhg-text-primary) !important;
    }

    .red,
    .cRed {
      color: var(--mhg-danger) !important;
    }

    .blue {
      color: var(--mhg-link-blue) !important;
    }

    .box-gray,
    .outer {
      background-color: var(--mhg-bg-surface) !important;
      border-color: var(--mhg-border) !important;
    }

    .shadow,
    .shadow-gray {
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45) !important;
    }

    .top_banner {
      background-color: var(--mhg-bg-surface) !important;
      border-color: var(--mhg-border) !important;
    }

    /* ================= 顶部工具栏 ================= */
    .topper {
      background: #17191e !important;
      border-bottom: 1px solid var(--mhg-border) !important;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4) !important;
      color: var(--mhg-text-muted) !important;
    }

    .topper a {
      color: var(--mhg-text-secondary) !important;
    }

    .topper a:hover {
      color: var(--mhg-accent-hover) !important;
    }

    .user-view .handle {
      color: var(--mhg-text-secondary) !important;
      border-color: transparent !important;
    }

    .user-area .over .handle {
      background-color: var(--mhg-bg-elevated) !important;
      border-color: var(--mhg-border-strong) !important;
      color: var(--mhg-text-primary) !important;
    }

    .user-view .panel,
    #hListBox {
      background-color: var(--mhg-bg-surface) !important;
      border-color: var(--mhg-border-strong) !important;
      color: var(--mhg-text-primary) !important;
    }

    .hlist li {
      border-bottom-color: var(--mhg-border) !important;
    }

    .hlist li:hover {
      background-color: var(--mhg-bg-hover) !important;
    }

    .hlist a {
      color: var(--mhg-text-primary) !important;
    }

    .hlist-remove {
      background-color: var(--mhg-bg-elevated) !important;
      border-top: 1px solid var(--mhg-border) !important;
    }

    .hlist-remove a {
      color: var(--mhg-text-secondary) !important;
    }

    /* 夜间模式切换按钮（插入顶部工具栏） */
    #mhgDarkToggle {
      margin-left: 10px;
      padding: 1px 7px;
      border-radius: 3px;
      background-color: var(--mhg-bg-elevated);
      border: 1px solid var(--mhg-border-strong);
      color: var(--mhg-accent-hover) !important;
      cursor: pointer;
      text-decoration: none !important;
      font-size: 12px;
    }

    #mhgDarkToggle:hover {
      background-color: var(--mhg-bg-hover);
      border-color: var(--mhg-accent);
    }

    /* ================= 头部 Logo 与搜索栏 ================= */
    .header .logo a {
      filter: brightness(1.1) drop-shadow(0 0 1px rgba(255, 255, 255, 0.3));
    }

    .search,
    .searchBox {
      background-image: none !important;
    }

    .search fieldset,
    .searchBox fieldset {
      background-image: none !important;
      background-color: var(--mhg-bg-input) !important;
      border: 1px solid var(--mhg-border-strong) !important;
      border-radius: 4px;
      overflow: hidden;
    }

    .search .keyword,
    input#txtKw,
    .searchBox .txtWord,
    input#txtWord {
      background-image: none !important;
      background-color: var(--mhg-bg-input) !important;
      color: var(--mhg-text-primary) !important;
      border: none !important;
    }

    .search .button,
    input#btnSearch,
    .searchBox .btnSend,
    input#btnSend {
      filter: brightness(0.92);
      border: none !important;
    }

    .search .button:hover,
    input#btnSearch:hover,
    .searchBox .btnSend:hover,
    input#btnSend:hover {
      filter: brightness(1.05);
    }

    .shortcuts a {
      color: var(--mhg-text-secondary) !important;
    }

    /* 搜索联想下拉框 */
    .suggest,
    .sugList {
      background-color: var(--mhg-bg-surface) !important;
      border: 1px solid var(--mhg-border-strong) !important;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.55) !important;
    }

    .suggest li,
    .sugList li {
      border-bottom-color: var(--mhg-border) !important;
      color: var(--mhg-text-secondary) !important;
    }

    .suggest li.selected,
    .suggest li:hover,
    .sugList li:hover,
    .sugList li.selected {
      background-color: var(--mhg-bg-hover) !important;
    }

    .suggest li strong,
    .suggest li a,
    .suggest li span a,
    .sugList li strong,
    .sugList li a,
    .sugList li span a {
      color: var(--mhg-text-primary) !important;
    }

    .suggest li em,
    .suggest li span.state,
    .suggest li acronym,
    .sugList li em,
    .sugList li span.state,
    .sugList li acronym {
      color: var(--mhg-text-muted) !important;
    }

    /* ================= 主导航栏 ================= */
    .nav-bar {
      background-color: #1f222a !important;
      border: 1px solid var(--mhg-border) !important;
    }

    .nav-main li a {
      background-image: none !important;
      background-color: transparent !important;
      color: var(--mhg-text-primary) !important;
      border-right: 1px solid var(--mhg-border) !important;
    }

    .nav-main li a:hover,
    .nav-main li.on a,
    .nav-main li.cur a,
    .nav-main li.selected a {
      background-color: #c8521c !important;
      color: #fff !important;
    }

    .nav-sub h2 {
      background-color: #262a34 !important;
      color: var(--mhg-text-primary) !important;
    }

    .nav-sub .nav-sub-cont-bg {
      background-color: rgba(15, 17, 21, 0.85) !important;
    }

    .nav-sub-cont {
      background-color: var(--mhg-bg-surface) !important;
      border: 1px solid var(--mhg-border-strong) !important;
      color: var(--mhg-text-secondary) !important;
    }

    .nav-sub-cont .filter {
      border-bottom-color: var(--mhg-border) !important;
    }

    .nav-sub-cont strong,
    .nav-sub-cont label {
      color: var(--mhg-text-primary) !important;
    }

    .nav-sub-cont a {
      color: var(--mhg-text-secondary) !important;
    }

    .nav-sub-cont a:hover {
      background-color: var(--mhg-bg-hover) !important;
      color: var(--mhg-accent-hover) !important;
    }

    .nav-less {
      background: #2f2618 !important;
      border-left: 1px solid var(--mhg-border) !important;
    }

    .nav-less a {
      color: #f6c453 !important;
    }

    .nav-less a:hover {
      color: #ffe08a !important;
    }

    /* ================= 通用标题条与选项卡 ================= */
    .bar-title,
    .bar-tab {
      background-image: none !important;
      background-color: var(--mhg-bg-elevated) !important;
      border-color: var(--mhg-border) !important;
      color: var(--mhg-text-secondary) !important;
    }

    .bar-title h2,
    .bar-title h3,
    .bar-tab h3,
    .bar-tab h5 {
      color: var(--mhg-text-primary) !important;
    }

    .latest-tab h3,
    .top-tab h5,
    .book-sort h5 {
      border-right-color: var(--mhg-border) !important;
    }

    .bar-title a,
    .bar-tab li a {
      color: var(--mhg-text-secondary) !important;
    }

    .bar-tab li {
      border-color: var(--mhg-border) !important;
    }

    .bar-tab li.on,
    .bar-tab li.selected,
    .bar-tab li.current,
    .latest-tab ul li.selected {
      background-color: var(--mhg-bg-surface) !important;
      border-left-color: var(--mhg-border) !important;
      border-right-color: var(--mhg-border) !important;
      border-bottom-color: var(--mhg-bg-surface) !important;
      border-top: 2px solid var(--mhg-accent) !important;
      color: var(--mhg-text-primary) !important;
    }

    .bar-tab li.on a,
    .bar-tab li.selected a,
    .bar-tab li.current a,
    .latest-tab ul li.selected a {
      color: var(--mhg-accent-hover) !important;
    }

    .nav-tab {
      background-color: var(--mhg-bg-elevated) !important;
      border-color: var(--mhg-border) !important;
    }

    .nav-tab li.on {
      background-color: var(--mhg-bg-surface) !important;
      color: var(--mhg-text-primary) !important;
    }

    /* ================= 首页 (/) ================= */
    .update-title h2 {
      background-color: var(--mhg-bg-page) !important;
      border-bottom-color: var(--mhg-bg-page) !important;
      color: var(--mhg-text-primary) !important;
    }

    .update-info {
      color: var(--mhg-text-secondary) !important;
    }

    .notice-bar,
    .notice-cont,
    .hotmanga-cont {
      background-color: var(--mhg-bg-surface) !important;
      border-color: var(--mhg-border) !important;
      color: var(--mhg-text-secondary) !important;
    }

    .notice-bar h2 {
      background-image: none !important;
      background-color: var(--mhg-bg-elevated) !important;
      border-right: 1px solid var(--mhg-border) !important;
      color: var(--mhg-accent-hover) !important;
    }

    .notice-bar .notice,
    .notice-bar .notice span,
    .notice-bar .notice a {
      color: var(--mhg-text-secondary) !important;
    }

    .cmt-cont,
    .index-cont,
    .reminder-cont,
    .idx-rank-cont,
    .idx-mc-cont,
    .idx-sc {
      background-color: var(--mhg-bg-surface) !important;
      border-color: var(--mhg-border) !important;
    }

    /* 保留三列分类榜各自的彩色顶部边框 */
    .idx-sc-cont {
      background-color: var(--mhg-bg-surface) !important;
      border-left-color: var(--mhg-border) !important;
      border-right-color: var(--mhg-border) !important;
      border-bottom-color: var(--mhg-border) !important;
    }

    .reminder-cont li {
      border-bottom-color: var(--mhg-border) !important;
    }

    .reminder-cont li:hover {
      background-color: var(--mhg-bg-hover) !important;
    }

    .chapter-cont a.title,
    .idx-mc-title li a {
      color: var(--mhg-text-primary) !important;
    }

    .idx-mc-title li.on {
      background-color: var(--mhg-bg-surface) !important;
      color: var(--mhg-accent-hover) !important;
      border-left-color: var(--mhg-border) !important;
      border-right-color: var(--mhg-border) !important;
      border-bottom-color: var(--mhg-bg-surface) !important;
    }

    .idx-rank-tab {
      background-color: var(--mhg-bg-elevated) !important;
      border-bottom-color: var(--mhg-border) !important;
    }

    .idx-rank-tab a {
      color: var(--mhg-text-secondary) !important;
      border-color: var(--mhg-border) !important;
    }

    .idx-rank-tab a.on {
      background-color: var(--mhg-bg-surface) !important;
      color: var(--mhg-accent-hover) !important;
      border-bottom-color: var(--mhg-bg-surface) !important;
    }

    .rank-cont li {
      border-bottom-color: var(--mhg-border) !important;
      color: var(--mhg-text-secondary) !important;
    }

    .rank-cont li a {
      color: var(--mhg-text-primary) !important;
    }

    .idx-rank-more a {
      background-color: var(--mhg-bg-elevated) !important;
      border-top: 1px solid var(--mhg-border) !important;
      color: var(--mhg-text-secondary) !important;
    }

    .idx-rank-more a:hover {
      background-color: var(--mhg-bg-hover) !important;
    }

    .idx-sc-cont h4 {
      background-color: var(--mhg-bg-elevated) !important;
      border-bottom-color: var(--mhg-border) !important;
      color: var(--mhg-text-primary) !important;
    }

    .idx-sc-bar li {
      background-color: var(--mhg-bg-elevated) !important;
      border-color: var(--mhg-border) !important;
    }

    .idx-sc-bar li a {
      color: var(--mhg-text-secondary) !important;
    }

    .idx-sc-bar li.on {
      background-color: var(--mhg-bg-surface) !important;
      border-left-color: var(--mhg-border) !important;
      border-right-color: var(--mhg-border) !important;
      border-bottom-color: var(--mhg-bg-surface) !important;
    }

    .idx-sc-bar li.on a {
      color: var(--mhg-accent-hover) !important;
    }

    .index-cont dl,
    .index-cont div {
      border-color: var(--mhg-border) !important;
    }

    .index-cont a {
      color: var(--mhg-text-secondary) !important;
    }

    .index-cont a:hover {
      background-color: var(--mhg-bg-hover) !important;
      color: var(--mhg-accent-hover) !important;
    }

    /* ================= 最新更新页 (/update/) ================= */
    .latest-cont {
      background-color: var(--mhg-bg-surface) !important;
      border: 1px solid var(--mhg-border) !important;
      border-top: none !important;
    }

    .latest-cont h5 {
      background-color: var(--mhg-bg-elevated) !important;
      border-top-color: var(--mhg-border) !important;
      border-bottom-color: var(--mhg-border) !important;
      color: var(--mhg-text-secondary) !important;
    }

    .latest-cont h5 strong {
      color: var(--mhg-text-primary) !important;
    }

    .latest-list li {
      border-color: var(--mhg-border) !important;
    }

    .latest-list p.ell a,
    .cover-list p.ell a,
    .book-list p.ell a,
    .similar-list p.ell a,
    .update-wrap p.ell a,
    .idx-mc-cont p.ell a {
      color: var(--mhg-text-primary) !important;
    }

    .latest-list .dt,
    .latest-list .dt em {
      color: var(--mhg-text-muted) !important;
    }

    /* ================= 漫画详情页 (/comic/<id>/) ================= */
    .crumb {
      color: var(--mhg-text-muted) !important;
    }

    .crumb a {
      color: var(--mhg-text-secondary) !important;
    }

    .crumb em {
      color: var(--mhg-text-primary) !important;
    }

    /* 使用 Flex 布局防止添加卡片内边距后封面与标题栏相互挤压或换行 */
    .book-cont {
      display: flex !important;
      align-items: flex-start !important;
      gap: 14px !important;
      background-color: var(--mhg-bg-surface) !important;
      border: 1px solid var(--mhg-border) !important;
      padding: 12px !important;
      box-sizing: border-box !important;
      border-radius: 4px;
    }

    .book-cont.cf::before,
    .book-cont.cf::after {
      display: none !important;
      content: none !important;
    }

    .book-cont .book-cover {
      float: none !important;
      flex: 0 0 192px !important;
      width: 192px !important;
    }

    .book-cont .book-detail {
      float: none !important;
      flex: 1 1 0% !important;
      width: auto !important;
      min-width: 0 !important;
    }

    .book-cover p.hcover {
      border-color: var(--mhg-border-strong) !important;
      background-color: var(--mhg-bg-page) !important;
    }

    .book-detail .rank {
      color: #ffffff !important;
      opacity: 0.08 !important;
    }

    .book-title {
      border-bottom-color: var(--mhg-border) !important;
    }

    .book-title h1 {
      color: var(--mhg-text-primary) !important;
    }

    .book-title h2 {
      color: var(--mhg-text-muted) !important;
    }

    .detail-list li {
      color: var(--mhg-text-secondary) !important;
      border-bottom-color: var(--mhg-border) !important;
    }

    .detail-list li strong {
      color: var(--mhg-text-muted) !important;
    }

    .detail-list li a {
      color: var(--mhg-text-primary) !important;
    }

    .detail-list li.status a.blue {
      color: var(--mhg-link-blue) !important;
    }

    .book-intro {
      color: var(--mhg-text-secondary) !important;
      border-top-color: var(--mhg-border) !important;
    }

    .book-intro a.intro-act {
      color: var(--mhg-accent-hover) !important;
    }

    /* 详情页操作按钮为彩色精灵图按钮，适当降低亮度以融入暗色 */
    .book-btn a {
      filter: brightness(0.92);
    }

    .book-btn a:hover {
      filter: brightness(1.06);
    }

    /* 同类推荐（可折叠） */
    .book-similar {
      background-color: var(--mhg-bg-surface) !important;
      border-color: var(--mhg-border) !important;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35) !important;
      border-radius: 4px;
    }

    .book-similar > h3 {
      border-bottom: 1px solid var(--mhg-border) !important;
      color: var(--mhg-text-primary) !important;
      transition: background-color 0.15s ease;
    }

    .book-similar > h3:hover {
      background-color: var(--mhg-bg-hover) !important;
    }

    .mhg-similar-toggle {
      color: var(--mhg-accent-hover) !important;
    }

    /* 章节列表区域 */
    .chapter-bar {
      background-color: var(--mhg-bg-elevated) !important;
      border-top-color: var(--mhg-border-strong) !important;
      border-bottom-color: var(--mhg-border) !important;
      color: var(--mhg-text-secondary) !important;
    }

    .chapter-bar h3 {
      background-color: transparent !important;
      color: var(--mhg-text-primary) !important;
    }

    .chapter-bar a {
      color: var(--mhg-link-blue) !important;
    }

    .chapter-tip {
      background-color: #292316 !important;
      border-color: #5a4822 !important;
      color: #e6d093 !important;
    }

    .chapter-tip-18 {
      background-color: #2e181c !important;
      border-color: #7c2d38 !important;
      color: #ff94a0 !important;
    }

    .warning-bar {
      background-color: var(--mhg-bg-surface) !important;
      border: 1px solid var(--mhg-border) !important;
    }

    .warning-bar p {
      color: var(--mhg-text-secondary) !important;
    }

    .warning-bar a {
      border-color: var(--mhg-border-strong) !important;
      color: var(--mhg-text-secondary) !important;
    }

    /* 章节分页标签 */
    .chapter-page li a {
      background-color: var(--mhg-bg-elevated) !important;
      color: var(--mhg-text-secondary) !important;
      border: 1px solid var(--mhg-border) !important;
    }

    .chapter-page li a:hover {
      background-color: var(--mhg-bg-hover) !important;
      color: var(--mhg-text-primary) !important;
    }

    .chapter-page li.on a {
      background-color: #c8521c !important;
      border-color: #c8521c !important;
      color: #ffffff !important;
    }

    .chapter-page li.on a i {
      border-top-color: #c8521c !important;
    }

    /* 具体章节按钮（保留已读/未读区分） */
    .chapter-list li a {
      background-color: var(--mhg-bg-elevated) !important;
      border-color: var(--mhg-border) !important;
      color: var(--mhg-text-primary) !important;
      box-shadow: none !important;
      border-radius: 3px;
    }

    .chapter-list li a span {
      border-color: transparent !important;
      box-shadow: none !important;
    }

    .chapter-list li a i {
      color: var(--mhg-text-muted) !important;
    }

    .chapter-list li a:visited {
      background-color: #17191e !important;
      border-color: #252830 !important;
      color: #6b7280 !important;
    }

    .chapter-list li a:visited i {
      color: #505662 !important;
    }

    .chapter-list li a:hover {
      background-image: none !important;
      background-color: var(--mhg-accent-bg) !important;
      border-color: var(--mhg-accent) !important;
      color: var(--mhg-accent-hover) !important;
    }

    .chapter-list li a.status2 {
      background-color: #181a1f !important;
      color: #555c68 !important;
    }

    /* 右侧评分框 */
    .score {
      background-color: var(--mhg-bg-surface) !important;
      border-color: var(--mhg-border) !important;
      color: var(--mhg-text-secondary) !important;
    }

    .score .total {
      border-bottom-color: var(--mhg-border) !important;
    }

    .score-per {
      border-top-color: var(--mhg-border) !important;
      border-bottom-color: var(--mhg-border) !important;
    }

    .score-per p,
    .score-vote,
    .score-amo {
      color: var(--mhg-text-secondary) !important;
    }

    .score-vote {
      border-top-color: var(--mhg-border) !important;
    }

    .vote-tip {
      background-color: #2a2415 !important;
      border-color: #5c4d24 !important;
      color: #ead596 !important;
    }

    /* ================= 评论区与弹窗 ================= */
    .comment,
    .commentBox {
      background-color: var(--mhg-bg-surface) !important;
      border-color: var(--mhg-border) !important;
    }

    .commentBox h2 {
      background-image: none !important;
      border-left: 3px solid var(--mhg-link-blue) !important;
      padding-left: 10px !important;
      border-bottom-color: var(--mhg-border) !important;
    }

    .commentBox h2 .t_c {
      color: var(--mhg-text-primary) !important;
    }

    .commentBox .comment_num,
    .num_S_txt,
    .loginName,
    .loginName a {
      color: var(--mhg-text-secondary) !important;
    }

    .commentBox .textareaDiv {
      background-color: var(--mhg-bg-input) !important;
      border-color: var(--mhg-border-strong) !important;
    }

    .commentBox .textareaDiv .textare {
      background-color: var(--mhg-bg-input) !important;
      color: var(--mhg-text-primary) !important;
    }

    .commentBox .func_area {
      background-color: var(--mhg-bg-elevated) !important;
      border-color: var(--mhg-border) !important;
    }

    .comment_tab {
      border-bottom-color: var(--mhg-border) !important;
      color: var(--mhg-text-secondary) !important;
    }

    .comment_tab li.cur {
      color: var(--mhg-link-blue) !important;
      border-bottom-color: var(--mhg-link-blue) !important;
    }

    .comment_con_li {
      border-bottom-color: var(--mhg-border) !important;
    }

    .comment_con_li .photo,
    .photo.bor {
      border-color: var(--mhg-border-strong) !important;
    }

    .content_r .text,
    .content_r .textCon {
      color: var(--mhg-text-primary) !important;
    }

    .info_bar .userName {
      color: var(--mhg-link-blue) !important;
    }

    .info_bar .floor,
    .btm_bar,
    .btm_bar .time,
    .btm_bar a {
      color: var(--mhg-text-muted) !important;
    }

    .reply_content {
      background-color: #20252e !important;
      border-color: var(--mhg-border-strong) !important;
    }

    .reply_content .comment_con_li {
      border-bottom-color: var(--mhg-border-strong) !important;
    }

    .faceBox {
      background-color: var(--mhg-bg-elevated) !important;
      border-color: var(--mhg-border-strong) !important;
    }

    .faceBox .face,
    .faceBox .face li {
      border-color: var(--mhg-border) !important;
    }

    .SubmitBtn.unClick,
    .SubBtn_load {
      background-color: var(--mhg-bg-hover) !important;
      color: var(--mhg-text-muted) !important;
    }

    .reply_box .CancelBtn,
    .conmment_layer .cancelBtn {
      background-color: var(--mhg-bg-elevated) !important;
      border-color: var(--mhg-border-strong) !important;
      color: var(--mhg-text-secondary) !important;
    }

    .conmment_layer,
    .Choose_way,
    .ui-dialog {
      background-color: var(--mhg-bg-surface) !important;
      border-color: var(--mhg-border-strong) !important;
      color: var(--mhg-text-primary) !important;
    }

    .conmment_layer h2,
    .account_btm_cont,
    .mark,
    .ui-dialog-header {
      border-color: var(--mhg-border) !important;
    }

    .ui-dialog-title,
    .ui-dialog-body,
    .conmment_layer .textCen,
    .pwdno_bound_tit,
    .hint_noPhoneTied {
      color: var(--mhg-text-primary) !important;
    }

    .conmment_layer .select,
    .conmment_layer .reportTxt {
      color: var(--mhg-text-secondary) !important;
    }

    .ui-dialog-footer button {
      background-color: var(--mhg-bg-elevated) !important;
      border-color: var(--mhg-border-strong) !important;
      color: var(--mhg-text-primary) !important;
    }

    .ui-dialog-footer button:hover {
      background-color: var(--mhg-bg-hover) !important;
    }

    .toolTip .tip-box {
      background-color: #2b2416 !important;
      border-color: #5e4b25 !important;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45) !important;
      color: #f0dba2 !important;
    }

    /* ================= 漫画大全 (/list/)、排行榜 (/rank/)、搜索页 (/s/) ================= */
    .filter-nav,
    .filter-title h2,
    .category-list,
    .top-cont,
    .book-result {
      background-color: var(--mhg-bg-surface) !important;
      border-color: var(--mhg-border) !important;
    }

    .filter {
      border-bottom-color: var(--mhg-border) !important;
    }

    .filter-nav a {
      color: var(--mhg-text-secondary) !important;
    }

    .filter-nav a:hover,
    .filter-nav a.on {
      color: var(--mhg-accent-hover) !important;
    }

    .filter:hover,
    .category-list li:hover {
      background-color: var(--mhg-bg-hover) !important;
    }

    .filter-click {
      border-left-color: var(--mhg-border) !important;
    }

    .filter-click a {
      background-color: var(--mhg-bg-elevated) !important;
      border-color: var(--mhg-border-strong) !important;
      color: var(--mhg-text-secondary) !important;
    }

    .filter-click a:hover {
      background-color: var(--mhg-bg-hover) !important;
      color: var(--mhg-accent-hover) !important;
    }

    .book-sort {
      border-color: var(--mhg-border) !important;
    }

    .book-list .updateon,
    .book-list .updateon em {
      color: var(--mhg-text-muted) !important;
    }

    .category-list h3 {
      background-color: var(--mhg-bg-elevated) !important;
      border-bottom-color: var(--mhg-border) !important;
    }

    .category-list li {
      border-bottom-color: var(--mhg-border) !important;
    }

    .category-list li.selected {
      background-image: none !important;
      background-color: var(--mhg-accent-bg) !important;
      border-left: 3px solid var(--mhg-accent) !important;
    }

    .category-list li.selected a {
      color: var(--mhg-accent-hover) !important;
    }

    .rank-detail th {
      background-color: var(--mhg-bg-elevated) !important;
      border-color: var(--mhg-border) !important;
      color: var(--mhg-text-secondary) !important;
    }

    .rank-detail td {
      border-color: var(--mhg-border) !important;
      color: var(--mhg-text-secondary) !important;
    }

    .rank-detail tr:hover td {
      background-color: var(--mhg-bg-hover) !important;
    }

    .rank-split th,
    .rank-split-first th {
      background-color: var(--mhg-bg-surface) !important;
    }

    .hotkey,
    .hotkey a {
      color: var(--mhg-text-secondary) !important;
    }

    .book-result li {
      border-bottom-color: var(--mhg-border) !important;
    }

    .book-result .book-detail dt a {
      color: var(--mhg-text-primary) !important;
    }

    .book-result .book-detail dd {
      color: var(--mhg-text-secondary) !important;
    }

    .book-result .book-detail dd strong {
      color: var(--mhg-text-muted) !important;
    }

    .result-none {
      background-color: var(--mhg-bg-surface) !important;
      border-color: var(--mhg-border) !important;
      color: var(--mhg-text-secondary) !important;
    }

    /* ================= 分页器 ================= */
    .pager a,
    .pager span,
    #page_new.page a,
    #page_new.page span {
      background-image: none !important;
      background-color: var(--mhg-bg-elevated) !important;
      border: 1px solid var(--mhg-border-strong) !important;
      color: var(--mhg-text-secondary) !important;
    }

    .pager a:hover,
    #page_new.page a:hover {
      background-color: var(--mhg-bg-hover) !important;
      border-color: var(--mhg-accent) !important;
      color: var(--mhg-accent-hover) !important;
    }

    .pager span.current,
    #page_new.page a.cu {
      background-color: #c8521c !important;
      border-color: #c8521c !important;
      color: #ffffff !important;
    }

    .pager span.disabled {
      background-color: var(--mhg-bg-surface) !important;
      color: #4f5561 !important;
      border-color: var(--mhg-border) !important;
    }

    /* ================= 页脚与返回顶部 ================= */
    .footer,
    .footer-wrap {
      background-color: #16181d !important;
      border-top-color: var(--mhg-border) !important;
    }

    .footer-cont {
      color: var(--mhg-text-muted) !important;
    }

    .footer-cont a {
      color: var(--mhg-text-secondary) !important;
    }

    .backToTop a {
      background-color: var(--mhg-bg-elevated) !important;
      border: 1px solid var(--mhg-border-strong) !important;
      border-radius: 4px;
      opacity: 0.85;
    }

    .backToTop a:hover {
      background-color: var(--mhg-bg-hover) !important;
      opacity: 1;
    }
  `;

  function injectStyle(id, cssText) {
    let styleEl = document.getElementById(id);
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = id;
      styleEl.textContent = cssText;
      (document.head || document.documentElement).appendChild(styleEl);
    }
  }

  function applyDarkStyle(enabled) {
    const styleEl = document.getElementById(DARK_STYLE_ID);
    if (enabled) {
      injectStyle(DARK_STYLE_ID, DARK_CSS);
    } else if (styleEl) {
      styleEl.remove();
    }
    const toggleBtn = document.getElementById('mhgDarkToggle');
    if (toggleBtn) {
      toggleBtn.textContent = enabled ? '切換日間模式' : '切換夜間模式';
    }
  }

  function toggleDarkMode() {
    const next = !isDarkEnabled();
    setDarkEnabled(next);
    applyDarkStyle(next);
  }

  // 在 document-start 阶段尽早注入，防止页面加载时白屏闪烁与相关漫画闪烁展开
  injectStyle(LAYOUT_STYLE_ID, LAYOUT_CSS);
  applyDarkStyle(isDarkEnabled());

  // DOM 加载后挂载交互组件
  function initUI() {
    // 1. 顶部工具栏暗黑模式切换按钮
    if (!document.getElementById('mhgDarkToggle')) {
      const target = document.querySelector('.topper .fl') || document.querySelector('.header .sider');
      if (target) {
        const btn = document.createElement('a');
        btn.id = 'mhgDarkToggle';
        btn.href = 'javascript:void(0);';
        btn.textContent = isDarkEnabled() ? '切換日間模式' : '切換夜間模式';
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          toggleDarkMode();
        });
        target.appendChild(btn);
      }
    }

    // 2. 详情页「相关漫画」折叠交互（默认折叠）
    const similarBox = document.querySelector('.book-similar');
    if (similarBox && !similarBox.dataset.mhgCollapsible) {
      similarBox.dataset.mhgCollapsible = '1';
      const heading = similarBox.querySelector(':scope > h3');
      if (heading) {
        const indicator = document.createElement('span');
        indicator.className = 'mhg-similar-toggle';
        indicator.textContent = '展開 ▾';
        heading.appendChild(indicator);

        heading.addEventListener('click', function () {
          const expanded = similarBox.classList.toggle('mhg-expanded');
          indicator.textContent = expanded ? '收起 ▴' : '展開 ▾';
        });
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUI, { once: true });
  } else {
    initUI();
  }

  // 注册油猴菜单快捷切换
  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('切换暗黑/日间模式', toggleDarkMode);
  }
})();
