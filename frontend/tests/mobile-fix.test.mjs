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
