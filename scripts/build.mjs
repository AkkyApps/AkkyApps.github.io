#!/usr/bin/env node
// akkyapps-lp ビルドスクリプト(依存ゼロ・Node 標準ライブラリのみ)
//
//   node scripts/build.mjs        # data/apps.json + templates/index.template.html → index.html
//   node scripts/build.mjs --check # 生成結果が index.html と一致するか検証(CI/コミット前用)
//
// index.html は生成物。直接編集せず data/apps.json またはテンプレートを編集すること。

import { checkAppCatalog } from "./check-app-catalog.mjs";
import { checkAppNotices } from "./check-app-notices.mjs";

checkAppCatalog();
checkAppNotices();

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = JSON.parse(readFileSync(join(root, "data", "apps.json"), "utf8"));
const template = readFileSync(join(root, "templates", "index.template.html"), "utf8");
const NEWS_VISIBLE_LIMIT = 12;

const esc = (s) =>
  String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const escAttr = (s) => esc(s).replaceAll('"', "&quot;");

function validateData() {
  const appIds = new Set();
  for (const app of data.apps) {
    if (appIds.has(app.id)) throw new Error(`Duplicate app id: ${app.id}`);
    appIds.add(app.id);
  }

  const newsKeys = new Set();
  for (const item of data.news ?? []) {
    if (!appIds.has(item.appId)) throw new Error(`Unknown News app id: ${item.appId}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(item.date)) throw new Error(`Invalid News date: ${item.date}`);
    const key = `${item.appId}@${item.version}`;
    if (newsKeys.has(key)) throw new Error(`Duplicate News version: ${key}`);
    newsKeys.add(key);
  }

  for (const app of data.apps.filter((item) => item.status === "released")) {
    if (!app.appStoreId) throw new Error(`Released app is missing appStoreId: ${app.id}`);
    if (!newsKeys.has(`${app.id}@${app.version}`)) {
      throw new Error(`Current released version is missing from News: ${app.id}@${app.version}`);
    }
  }
}

validateData();

const featured = data.featured ?? [];
const featuredIds = new Set(featured.map((item) => item.appId));
if (featuredIds.size !== featured.length) throw new Error('Duplicate featured app');
for (const item of featured) {
  if (!data.apps.some((app) => app.id === item.appId && app.status === 'released')) {
    throw new Error(`Featured app must be released: ${item.appId}`);
  }
  if (item.screenshot) {
    const { src, width, height, alt } = item.screenshot;
    if (!/^images\/app-store\/[a-z0-9-]+\.webp$/.test(src) ||
        ![width, height].every((value) => Number.isInteger(value) && value > 0) ||
        typeof alt !== "string" || !alt.trim() ||
        !readFileSync(join(root, src)).length) {
      throw new Error(`Invalid featured screenshot: ${item.appId}`);
    }
  }
}

const APPLE_SVG =
  '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M11.182 8.39C11.17 6.888 12.42 6.16 12.48 6.12c-.7-1.023-1.793-1.162-2.18-1.18-0.93-.094-1.814.549-2.285.549-.47 0-1.197-.535-1.97-.52-1.014.015-1.95.59-2.473 1.5C2.47 8.13 3.23 10.91 4.24 12.44c.5.722 1.098 1.537 1.884 1.508.754-.03 1.04-.487 1.952-.487.912 0 1.172.487 1.972.472.813-.014 1.326-.74 1.82-1.463.576-.836.812-1.651.824-1.693-.018-.008-1.528-.587-1.51-2.387z" fill="white"/><path d="M9.773 3.48C10.198 2.97 10.48 2.27 10.4 1.56c-.596.025-1.323.4-1.75.904-.388.45-.726 1.172-.635 1.86.666.05 1.34-.34 1.758-.844z" fill="white"/></svg>';

const EXT_ARROW_SVG = [
  '          <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">',
  '            <path d="M4.5 2.5H10.5V8.5M10.5 2.5L2.5 10.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  "          </svg>",
].join("\n");

const DOWNLOAD_SVG = [
  '          <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">',
  '            <path d="M6.5 1.5V8.5M6.5 8.5L3.5 5.5M6.5 8.5L9.5 5.5M2.5 11.5H10.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  "          </svg>",
].join("\n");

function renderIcon(app) {
  const icon = app.icon;
  if (icon.type === "pair") {
    return [
      `        <div class="app-icon-pair" aria-label="${escAttr(app.name)} app icon, light and dark modes">`,
      `          <img class="mode-icon mode-icon--light" src="${icon.light}" alt="">`,
      `          <img class="mode-icon mode-icon--dark" src="${icon.dark}" alt="">`,
      "        </div>",
    ].join("\n");
  }
  if (icon.type === "silhouette") {
    return [
      '        <div class="app-icon app-icon--silhouette" aria-hidden="true">',
      '          <svg viewBox="0 0 48 48">',
      ...icon.paths.map((d) => `            <path d="${d}" />`),
      "          </svg>",
      "        </div>",
    ].join("\n");
  }
  if (icon.type === "emoji") {
    return `        <div class="app-icon icon-tool" style="display:flex;align-items:center;justify-content:center;font-size:28px;">${icon.emoji}</div>`;
  }
  // single
  return [
    '        <div class="app-icon">',
    `          <img src="${icon.src}" alt="${escAttr(app.name)} app icon">`,
    "        </div>",
  ].join("\n");
}

function renderLink(link) {
  if (link.type === "external") {
    return [
      `        <a class="open-tool-btn" href="${link.href}" target="_blank" rel="noopener" aria-label="${escAttr(link.aria)}">`,
      `          ${esc(link.label)}`,
      "        </a>",
    ].join("\n");
  }
  const svg = link.type === "download" ? DOWNLOAD_SVG : EXT_ARROW_SVG;
  return [
    `        <a class="open-tool-btn" href="${link.href}" aria-label="${escAttr(link.aria)}">`,
    `          ${esc(link.label)}`,
    svg,
    "        </a>",
  ].join("\n");
}

function renderFooter(app) {
  const parts = [];
  if (app.status === "coming") {
    parts.push('        <span class="coming-soon-badge">Coming Soon</span>');
  }
  if (app.appStoreUrl) {
    parts.push(
      [
        `        <a class="app-store-btn" href="${app.appStoreUrl}" target="_blank" rel="noopener" aria-label="Download ${escAttr(app.name)} on the App Store">`,
        `          ${APPLE_SVG}`,
        "          App Store",
        "        </a>",
      ].join("\n"),
    );
  }
  for (const link of app.links ?? []) parts.push(renderLink(link));
  if (parts.length === 0) return null;
  return ['      <div class="app-footer">', ...parts, "      </div>"].join("\n");
}

function renderCard(app) {
  const lines = [
    `    <!-- ${app.comment ?? app.name} -->`,
    `    <div class="app-card${app.status === "coming" ? " app-card--coming" : ""}">`,
    '      <div class="app-header">',
    renderIcon(app),
    '        <div class="app-meta">',
    `          <div class="app-name">${esc(app.name)}</div>`,
    `          <div class="app-category">${esc(app.category)}</div>`,
    "        </div>",
    "      </div>",
    `      <p class="app-desc">${esc(app.desc)}</p>`,
  ];
  if (app.features?.length) {
    lines.push(
      '      <ul class="tool-features">',
      ...app.features.map((f) => `        <li>${esc(f)}</li>`),
      "      </ul>",
    );
  }
  const footer = renderFooter(app);
  if (footer) lines.push(footer);
  lines.push("    </div>");
  return lines.join("\n");
}

function renderSection(section, apps) {
  const cards = apps.map(renderCard).join("\n\n");
  return [
    `<!-- ${section.comment} -->`,
    `<section class="apps-section" id="${section.id}">`,
    `  <h2 class="section-label">${esc(section.label)}</h2>`,
    '  <div class="apps-grid">',
    "",
    cards,
    "",
    "  </div>",
    "</section>",
  ].join("\n");
}

function renderNewsItem(item) {
  const app = data.apps.find((a) => a.id === item.appId);
  const title = item.title ?? `${app?.name ?? item.appId} ${item.version} を公開しました`;
  const titleHtml = item.url
    ? `<a href="${item.url}" target="_blank" rel="noopener">${esc(title)}</a>`
    : esc(title);
  const lines = [
    '    <div class="news-item">',
    `      <div class="news-date">${esc(item.date)}</div>`,
    '      <div class="news-content">',
    `        <div class="news-title">${titleHtml}</div>`,
  ];
  if (item.body) {
    const body = Array.isArray(item.body) ? item.body.join("\n") : item.body;
    lines.push(`        <p class="news-text">${esc(body)}</p>`);
  }
  lines.push("      </div>", "    </div>");
  return lines.join("\n");
}

function renderNewsSection(news) {
  if (!news?.length) return "";
  const sorted = news
    .map((item, index) => ({ item, index }))
    .sort((a, b) => String(b.item.date).localeCompare(String(a.item.date)) || a.index - b.index)
    .map(({ item }) => item);
  const latestItems = sorted.slice(0, NEWS_VISIBLE_LIMIT).map(renderNewsItem).join("\n");
  const archive = sorted.slice(NEWS_VISIBLE_LIMIT);
  const archiveHtml = archive.length
    ? [
        '  <details class="news-history">',
        `    <summary>過去の更新履歴を表示（${archive.length}件）</summary>`,
        '    <div class="news-list news-list--archive">',
        archive.map(renderNewsItem).join("\n"),
        "    </div>",
        "  </details>",
      ].join("\n")
    : "";
  return [
    "",
    "<!-- NEWS -->",
    '<section class="apps-section" id="news">',
    '  <h2 class="section-label">News</h2>',
    '  <div class="news-list">',
    latestItems,
    "  </div>",
    archiveHtml,
    "</section>",
    "",
  ].filter(Boolean).join("\n");
}

// ── 組み立て ──
const featuredHtml = featured.length ? `<section class="apps-section featured-section" id="featured" aria-labelledby="featured-title">
  <h2 class="section-label" id="featured-title">おすすめのアプリ</h2>
  <div class="featured-grid">${featured.map((item) => {
    const app = data.apps.find((app) => app.id === item.appId);
    return `<article class="app-card featured-card featured-card--${escAttr(app.id)}">
      <div class="featured-copy"><div class="featured-brand">${renderIcon(app)}
      <p class="featured-name">${esc(app.name)}</p></div>
      <h3>${esc(item.headline)}</h3><p class="app-desc">${esc(item.description)}</p></div>${item.screenshot ? `
      <div class="featured-media"><img src="${escAttr(item.screenshot.src)}" width="${item.screenshot.width}" height="${item.screenshot.height}" alt="${escAttr(item.screenshot.alt)}" loading="lazy" decoding="async"></div>` : ""}
      <div class="featured-links">${renderFooter(app)}</div>
    </article>`;
  }).join('\n')}</div>
</section>` : '';
const sections = data.sections
  .map((s) => renderSection(s, data.apps.filter((a) => a.section === s.id && !featuredIds.has(a.id))))
  .join("\n\n");

const navLinks = [
  ...(featured.length ? ['      <a class="nav-link" href="#featured">おすすめ</a>'] : []),
  ...data.sections.map((s) => `      <a class="nav-link" href="#${s.id}">${esc(s.id === 'apps' ? 'アプリ' : s.id === 'kids' ? '学び' : s.label)}</a>`),
  ...(data.news?.length ? ['      <a class="nav-link" href="#news">News</a>'] : []),
].join("\n");

const html = template
  .replace("{{NAV_LINKS}}", navLinks)
  .replace("{{FEATURED_SECTION}}", featuredHtml)
  .replace("{{APP_SECTIONS}}", sections)
  .replace("{{NEWS_SECTION}}", renderNewsSection(data.news));

const outPath = join(root, "index.html");

if (process.argv.includes("--check")) {
  const current = readFileSync(outPath, "utf8");
  if (current === html) {
    console.log("OK: index.html is up to date.");
  } else {
    console.error("MISMATCH: index.html is stale. Run: node scripts/build.mjs");
    process.exit(1);
  }
} else {
  writeFileSync(outPath, html);
  console.log(`Wrote index.html (${html.length} bytes, apps: ${data.apps.length}, news: ${data.news?.length ?? 0})`);
}
