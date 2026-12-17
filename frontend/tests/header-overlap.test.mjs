import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../css/layout.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

// Staff/member nav has 8 items; the centred
// one-row nav overflowed at every width (1200px content column) over the Emerald theme selector ("Students"
// pill underneath it). The nav must wrap to its own second row there,
// scoped by :has() so the 2-item guest nav keeps its single row.
test("8-item signed-in nav always wraps instead of overlapping theme picker", () => {
  assert.doesNotMatch(css, /@media \(max-width: 1520px\)/);
  assert.match(css, /^\.topbar:has\(\.app-nav > :nth-child\(8\)\) \{[^}]*flex-wrap: wrap/m);
  assert.match(css, /\.topbar:has\(\.app-nav > :nth-child\(8\)\) \.app-nav \{[^}]*order: 3; flex-basis: 100%; flex-wrap: wrap/);
  assert.match(css, /\.topbar:has\(\.app-nav > :nth-child\(8\)\) \.topbar-side \{[^}]*order: 2; margin-left: auto/);
});

test("existing 1180px and 600px header breakpoints stay", () => {
  assert.match(css, /@media \(max-width: 1180px\)/);
  assert.match(css, /@media \(max-width: 600px\)/);
});

test("layout stylesheet cache-busted for the header fix", () => {
  assert.match(html, /layout\.css\?v=20261217-header-overlap2/);
});
