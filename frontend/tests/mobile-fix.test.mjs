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
