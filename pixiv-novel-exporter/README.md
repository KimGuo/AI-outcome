# Pixiv 小说导出与预览工具（Tampermonkey 油猴脚本）

从 Pixiv 小说详情页提取完整正文与元数据，支持页面内**沉浸式阅读 / TXT 预览**，以及一键导出为 **原生 EPUB 3.0**、**TXT** 或 **HTML** 文件。

## 功能特点

- **原生 EPUB 3.0 本地打包（零外部依赖）**：含标准 `nav.xhtml` 章节目录与元数据，可直接用 Apple Books、Calibre、Koodo Reader 等阅读器打开。
- **封面防盗链内嵌**：自动携带 Pixiv `Referer` 获取 `i.pximg.net` 封面并内嵌至 `.epub` / `.html` 与预览窗口，离线阅读不裂图。
- **完整 Pixiv 小说语法支持**：
  - 自动拉取完整全文，不受网页分页（`[newpage]`）截断影响；
  - 解析 `[chapter:章节名]` 自动生成章节标题与跳转目录；
  - 解析 `[[rb:汉字 > 假名]]` 渲染为 `<ruby>` 振假名（TXT 自动转为 `汉字(假名)`）；
  - 解析 `[[jumpuri:文本 > 链接]]` 等内联标记。
- **内置预览 / 阅读器窗口**：
  - 支持 **排版阅读** 与 **TXT 纯文本** 双视图切换；
  - 支持 **亮色 / 护眼羊皮纸 / 暗黑** 主题、字号缩放、宽屏模式、章节目录跳转、一键复制全文与新标签页独立打开。
- **SPA 无刷新路由适配**：在 Pixiv 站内任意切换页面，进入小说详情页（`/novel/show.php?id=...`）时右下角自动出现悬浮入口。

## 安装方法

1. 在浏览器中安装 [Tampermonkey（篡改猴）](https://www.tampermonkey.net/) 扩展。
2. 打开本目录下的 [`pixiv-novel-exporter.user.js`](./pixiv-novel-exporter.user.js)，点击页面右上角的 **Raw** 按钮，篡改猴会自动弹出安装页面，点击「安装」即可。
