import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../css/mobile-fix.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("mobile-fix stylesheet loads last", () => {
  assert.ok(html.indexOf("mobile-fix.css") > html.indexOf("hero-slideshow.css"));
});
test("book cards equal height, badge/button footer pinned with spacing", () => {
  assert.match(css, /\.book \{[^}]*display: flex; flex-direction: column; height: 100%/);
  assert.match(css, /\.book \.availability-badge \{ margin-top: auto/);
  assert.match(css, /\.book > \.btn[^{]*\{ margin-top: 12px; width: 100%/);
});
test("phones get two aligned columns, no horizontal overflow", () => {
  assert.match(css, /overflow-x: clip/);
  assert.match(css, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
});
test("header stays visible in sepia/light themes", () => {
  assert.match(css, /\.topbar \{ background: var\(--header-bg\)/);
  assert.match(css, /\.topbar \.app-nav a \{ color: rgba\(255,255,255,\.92\)/);
});

test("hero/stats lighter fresh colour per theme, text stays bright", () => {
  assert.match(css, /--hero-rgb: 6 95 70/);
  assert.match(css, /rgb\(var\(--hero-rgb\) \/ \.84\)/);
  assert.match(css, /--stats-a: #0b8457; --stats-b: #0e9f6e/);
  for (const t of ["dark", "midnight", "sepia", "purple", "ocean"])
    assert.match(css, new RegExp(`data-theme="${t}"[\\s\\S]*?--stats-a:`));
  assert.match(css, /\.hero \.sub \{ color: rgba\(255,255,255,\.94\)/);
  assert.match(css, /\.home-stat small \{ color: rgba\(255,255,255,\.94\)/);
});

test("desktop container stays centred, catalogue not stretched", () => {
  assert.match(css, /\.container \{ max-width: var\(--content-width, 1200px\); margin-inline: auto/);
  assert.doesNotMatch(css, /\.container,[^{]*\{ max-width: 100%/);
  assert.match(css, /@media \(min-width: 641px\)[\s\S]*?minmax\(248px, 1fr\)/);
});

test("divider/card/back-to-top accents are uniform theme tokens, no rainbow", () => {
  // catalogue divider follows the theme accent gradient
  assert.match(css, /\.section-head::after, \.mm-divider::after \{[^}]*background: var\(--ui-accent-grad\)/);
  assert.match(css, /--ui-accent-grad: linear-gradient\(90deg, var\(--accent\), var\(--accent-strong\)/);
  // every card nth-child rotation is overridden to the same accent
  assert.match(css, /\.book-grid \.book:nth-child\(3n\+2\)[\s\S]*?border-top: 4px solid var\(--accent\)/);
  assert.match(css, /\.book-grid \.book:nth-child\(5n\)[\s\S]*?border-left: 9px solid color-mix\(in srgb, var\(--accent\)/);
  assert.match(css, /\.service-card:nth-child\(4\)::before \{ background: var\(--accent\)/);
  assert.match(css, /\.stat-grid \.stat:nth-child\(3n\) \{[^}]*border-top-color: var\(--accent\)/);
  // back-to-top uses the theme gradient, not hardcoded emerald
  assert.match(css, /body > \.back-to-top \{[^}]*background: var\(--grad-primary\)/);
  const tail = css.slice(css.indexOf("Uniform theme accents"));
  assert.doesNotMatch(tail, /--spine-|--teal\)|--gold\)|#064e3b|#0a8a64/);
});
test("logout visible in every theme (danger text, not danger-ink)", () => {
  assert.match(css, /#logout-button\.user-menu-logout \{\s*color: var\(--danger\);/);
  assert.match(css, /#logout-button\.user-menu-logout:hover/);
  assert.doesNotMatch(css, /\.user-menu-logout \{ color: var\(--danger-ink/);
});
test("header text visible in every theme (no glass-bg cream header)", () => {
  assert.match(css, /html\[data-theme\] \.topbar \{ background: var\(--header-bg\); \}/);
  assert.match(css, /html\[data-theme\] \.topbar \.app-nav > a \{ color: rgba\(255,255,255,\.92\)/);
  assert.match(css, /html\[data-theme\] \.topbar \.app-nav > a\.active/);
  assert.match(css, /html\[data-theme\] \.topbar \.user-chip/);
});
test("notification bell glass, badge, ring, dropdown polished", () => {
  assert.match(css, /\.notify-button \{[^}]*border-radius: 50%/s);
  assert.match(css, /backdrop-filter: blur\(8px\)/);
  assert.match(css, /@keyframes bell-ring/);
  assert.match(css, /\.notify-panel \{[^}]*background: var\(--surface\); color: var\(--text\)/s);
});

test("sepia header specificity beats themes.css :not() glass rule", () => {
  assert.match(css, /html\[data-theme\]:not\(\[data-theme="emerald"\]\) \.topbar,\s*html\[data-theme="emerald"\] \.topbar \{[^}]*background: var\(--header-bg\) !important/s);
  assert.match(css, /\.topbar \.app-nav > a,[\s\S]*?background: rgba\(0,0,0,\.18\) !important/);
  assert.doesNotMatch(css, /min-width: 1180px/);
  assert.match(html, /mobile-fix\.css\?v=20261214-178/);
});

test("notification bell final: circle, badge unclipped, no stars, cache bust", () => {
  assert.match(css, /#notify-button\.notify-button \{[^}]*width: 44px; height: 44px/s);
  assert.match(css, /#notify-button\.notify-button \{[^}]*overflow: visible !important/s);
  assert.match(css, /#notify-button \.btn-stars[^{]*\{ display: none !important; \}/);
  assert.match(css, /#notify-button \.notify-badge \{[^}]*top: -5px; right: -5px; z-index: 2/s);
  assert.match(html, /mobile-fix\.css\?v=20261214-178/);
});

test("bell theme accent + facebook red badge, 9+ cap, cache bust", () => {
  assert.match(css, /#notify-button\.notify-button \{[^}]*background: linear-gradient\(145deg, var\(--accent-strong\), var\(--accent\)/s);
  assert.match(css, /#notify-button \.notify-badge \{[^}]*top: -4px; right: -6px; z-index: 3;[^}]*background: #e41e3f; color: #fff;/s);
  assert.match(html, /mobile-fix\.css\?v=20261214-178/);
});

test("circulation tables compact readable fit, mobile scroll", () => {
  assert.match(css, /\.desk-table \{ min-width: 0; width: 100%; font-size: 12\.5px; \}/);
  assert.match(css, /\.desk-table th, \.desk-table td \{ white-space: normal; padding: 8px 9px;/);
  assert.match(css, /@media \(max-width: 900px\) \{\s*\.desk-table \{ min-width: 760px; \}/);
  assert.match(html, /mobile-fix\.css\?v=20261214-178/);
});

test("no stale desk min-width/nowrap, final override fits headers", () => {
  assert.doesNotMatch(css, /min-width: 180px|min-width: 1180px|min-width: 150px|min-width: 170px/);
  assert.match(css, /FINAL desk-table override/);
  assert.match(css, /\.desk-table, \.requests-table, \.circ-table \{\s*table-layout: fixed !important; width: 100% !important; min-width: 0 !important;/);
  assert.match(css, /\.desk-table th, \.desk-table td,[\s\S]*?white-space: normal !important;/);
});
