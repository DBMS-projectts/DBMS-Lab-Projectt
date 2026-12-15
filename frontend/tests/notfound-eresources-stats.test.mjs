/* Residual fixes after PR #192/#193 live verification (2026-12-15):
   not-found view must end fully visible, e-Resources hero stats must
   never show physical counts under e-resource labels, and a catalogue
   search must not filter e-Resources to 0 on switch. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setupDom, waitFor, makeBooks, sleep } from "./harness.mjs";

test("not-found visibility guard is in motion.js + motion.css", () => {
  const motionJs = readFileSync(new URL("../js/motion.js", import.meta.url), "utf8");
  const motionCss = readFileSync(new URL("../css/motion.css", import.meta.url), "utf8");
  assert.ok(motionJs.includes("el.closest('#view-not-found')"),
    "scroll-reveal skips the not-found section");
  assert.ok(/#view-not-found \.catalogue \{ opacity: 1; transform: none; \}/.test(motionCss),
    "CSS guarantees not-found ends fully visible");
});

test("e-Resources switch: stats scope + search cleared", async () => {
  const physical = makeBooks(60);
  const ebooks = [901, 902].map(id => ({
    id, title: "Ebook " + id, isbn: "E-" + id, publicationYear: 2024,
    categoryName: "e-Books", authors: [], availableCopies: 0, totalCopies: 0,
    contentAvailable: true, downloadAvailable: false
  }));
  let releaseEStats;
  const eStatsGate = new Promise(resolve => { releaseEStats = resolve; });
  const handler = async (path) => {
    if (path.startsWith("/public/books/search")) {
      const params = new URLSearchParams(path.split("?")[1] || "");
      const search = params.get("search") || "";
      if (params.get("collection") === "eresources") {
        const content = search ? [] : ebooks;
        return { body: { content, totalElements: content.length } };
      }
      const content = search ? physical.slice(0, 1) : physical.slice(0, 48);
      return { body: { content, totalElements: search ? 1 : 60 } };
    }
    if (path.startsWith("/public/categories")) return { body: [
      { category_id: 1, category_name: "Science" },
      { category_id: 2, category_name: "e-Books" }] };
    if (path.startsWith("/public/catalogue-stats")) {
      if (path.includes("collection=eresources")) {
        await eStatsGate;
        return { body: { total_books: 220, available_copies: 220 } };
      }
      return { body: { total_books: 1002, available_copies: 2064 } };
    }
    return { status: 401, body: {} };
  };
  const { document, window } = setupDom({ handler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("result-count").textContent === "Showing 48 of 60 books",
    "physical catalogue first page");
  await waitFor(() => document.getElementById("home-stat-books").textContent === "1,002",
    "physical hero stats");
  assert.equal(document.getElementById("home-stat-copies").textContent, "2,064");

  /* Search the physical catalogue, then switch collection. */
  document.getElementById("search-input").value = "Linux";
  document.getElementById("search-form").dispatchEvent(
    new window.Event("submit", { bubbles: true, cancelable: true }));
  await waitFor(() => document.getElementById("result-count").textContent === "Showing 1 of 1 book",
    "physical search result");

  window.location.hash = "#/eresources";
  await sleep(60);
  /* Labels switched, but physical numbers must not sit under them
     while the e-resource stats are still in flight. */
  assert.equal(document.getElementById("home-stat-books-label").textContent, "e-Resources in catalogue");
  assert.notEqual(document.getElementById("home-stat-books").textContent, "1,002");
  assert.notEqual(document.getElementById("home-stat-copies").textContent, "2,064");
  assert.ok(!document.getElementById("hero-stats").textContent.includes("1002"));
  /* The catalogue query was cleared, so e-Resources opens unfiltered. */
  assert.equal(document.getElementById("search-input").value, "");

  releaseEStats();
  await waitFor(() => document.getElementById("result-count").textContent === "Showing 2 of 2 e-resources",
    "e-resources unfiltered");
  await waitFor(() => document.getElementById("home-stat-books").textContent === "220",
    "e-resource hero stats");
  assert.equal(document.getElementById("home-stat-copies").textContent, "220");
  assert.equal(document.getElementById("hero-stats").textContent, "220 e-resources in the catalogue");

  /* Unknown hash routes to the not-found view. */
  window.location.hash = "#/nonexistent-test-route";
  await waitFor(() => !document.getElementById("view-not-found").classList.contains("view-off"),
    "not-found view shown");
  assert.ok(document.getElementById("view-not-found").textContent.includes("Page not found"));
});
