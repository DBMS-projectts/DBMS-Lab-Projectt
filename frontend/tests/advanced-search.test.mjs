/* Advanced search disappeared (Rakib 2026-12-18): toggle was hidden
   in e-Resources mode. It must exist, stay visible in both
   collections, and toggle the panel. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const catalogue = readFileSync(new URL("../js/catalogue.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../css/mobile-fix.css", import.meta.url), "utf8");

test("advanced search button and panel exist in hero", () => {
  assert.match(index, /id="advanced-toggle"[^>]*>Advanced search</);
  assert.match(index, /id="advanced-panel"[^>]*hidden/);
  for (const id of ["adv-title","adv-author","adv-isbn","adv-category","adv-publisher","adv-sort","adv-available","adv-clear"])
    assert.ok(index.includes(`id="${id}"`), id);
});

test("toggle never hidden by collection, panel toggles", () => {
  assert.doesNotMatch(catalogue, /toggle\.hidden = !physical/);
  assert.match(catalogue, /toggle\.hidden = false/);
  assert.match(catalogue, /advanced-toggle"\)\?\.\addEventListener\("click"/);
  assert.match(catalogue, /panel\.hidden = !panel\.hidden/);
  assert.match(catalogue, /aria-expanded/);
});

test("advanced filters apply in both collections, responsive visibility", () => {
  assert.doesNotMatch(catalogue, /if \(advanced && collection === "physical"\)/);
  assert.match(css, /#advanced-toggle \{ display: inline-flex; visibility: visible; \}/);
  assert.match(css, /\.hero-search \.btn \{ flex: none; white-space: nowrap; \}/);
  assert.match(index, /mobile-fix\.css\?v=20261218-advancedsearch/);
});
