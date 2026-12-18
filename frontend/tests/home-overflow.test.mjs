/* Homepage horizontal overflow (Rakib video 2026-12-18): at laptop
   width the hero/stats were wider than the viewport, heading and
   search cut on the left. The container must pin its used width to
   min(content-width, 100%) and hero/stats/topbar children must be
   able to shrink, at desktop and mobile widths alike. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../css/mobile-fix.css", import.meta.url), "utf8");
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("home overflow: container width pinned to viewport", () => {
  assert.match(css, /\.container\s*\{[^}]*width:\s*min\(var\(--content-width, 1200px\), 100%\)/);
  assert.match(css, /\.topbar\s*\{[^}]*width:\s*100%[^}]*max-width:\s*100%/);
  assert.match(css, /\.hero, \.quote-band, \.chip-bar, \.home-stats\s*\{[^}]*width:\s*100%[^}]*min-width:\s*0/);
});

test("home overflow: hero copy/search and grids can shrink", () => {
  assert.match(css, /\.hero > \.hero-copy\s*\{[^}]*max-width:\s*min\(660px, 100%\)[^}]*min-width:\s*0/);
  assert.match(css, /\.hero \.hero-search\s*\{[^}]*max-width:\s*min\(640px, 100%\)/);
  assert.match(css, /\.home-stats\s*\{[^}]*grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(css, /\.home-stat\s*\{[^}]*min-width:\s*0/);
  assert.doesNotMatch(css, /\.home-stats\s*\{[^}]*grid-template-columns:\s*repeat\(4, 1fr\)/);
});

test("stats bar sits below hero, no overlap (marked screenshot)", () => {
  // home.css margin:-30px pulled stats over the hero bottom edge;
  // mobile-fix (loaded after home.css) must override with a positive
  // top margin and zero inline margin at every width.
  assert.match(css, /\.home-stats\s*\{[^}]*margin:\s*18px 0 0/);
  assert.doesNotMatch(css, /\.home-stats\s*\{[^}]*margin:[^;}]*-\d/);
});

test("home overflow: cache-bust so laptops get the fix", () => {
  assert.match(index, /mobile-fix\.css\?v=20261218-advancedsearch/);
});
