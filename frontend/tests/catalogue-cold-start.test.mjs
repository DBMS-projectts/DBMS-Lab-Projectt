/* Cold start: saved catalogue + stats paint instantly while the free
   backend wakes; a successful load refreshes the cache without ever
   storing e-resource URLs. */
import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, makeBooks } from "./harness.mjs";

const CACHE_KEY = "lims.catalogueCache.v1.guest.collection=physical&page=0&size=48";
let mode = "hang";
const { document, window } = setupDom({
  handler: async path => {
    if (mode === "hang") return new Promise(() => {}); /* waking backend */
    if (path.startsWith("/public/books/search")) {
      return { body: { content: makeBooks(2, [{
        id: 99, title: "Fresh Book", isbn: "ISBN-99", categoryName: "Science",
        authors: [], contentUrl: "https://example.test/secret",
        downloadUrl: "https://example.test/secret.pdf"
      }]), totalElements: 3 } };
    }
    if (path.startsWith("/public/categories")) {
      return { body: [{ category_id: 1, category_name: "Science" }] };
    }
    if (path.startsWith("/public/catalogue-stats")) {
      return { body: { total_books: 1002, available_copies: 2064 } };
    }
    return { status: 404, body: {} };
  }
});
globalThis.__LIMS_COLD_START_TIMING__ = { timeouts: [40, 40], backoffs: [10] };
window.localStorage.setItem(CACHE_KEY, JSON.stringify({
  books: [{ id: 7, title: "Saved Book", isbn: "ISBN-7", categoryName: "Science", authors: [] }],
  totalBooks: 1002, savedAt: Date.now()
}));
window.localStorage.setItem("lims.catalogueCache.v1.stats.physical",
  JSON.stringify({ total_books: 1002, available_copies: 2064, savedAt: Date.now() }));
window.localStorage.setItem("lims.catalogueCache.v1.categories",
  JSON.stringify({ names: ["Science"], savedAt: Date.now() }));

const { loadBooks } = await import("../js/catalogue.js");

test("saved catalogue and stats show instantly, then a clear retry state", async () => {
  const loading = loadBooks();
  /* Before any network answer: real saved book + stats, marked updating. */
  assert.match(document.getElementById("book-list").textContent, /Saved Book/);
  assert.match(document.getElementById("message").textContent, /Showing saved catalogue.*updating/);
  assert.equal(document.getElementById("home-stat-books").textContent, "1,002");
  assert.equal(document.getElementById("home-stat-copies").textContent, "2,064");
  await loading;
  /* Budget spent: saved books stay, no infinite Loading, Retry offered. */
  assert.match(document.getElementById("book-list").textContent, /Saved Book/);
  assert.match(document.getElementById("message").textContent, /could not update yet/);
  assert.equal(document.getElementById("catalogue-retry").hidden, false);
});

test("successful load replaces saved books and caches without resource URLs", async () => {
  mode = "ok";
  await loadBooks();
  await waitFor(() => document.getElementById("home-stat-books").textContent === "1,002",
    "stats painted");
  assert.match(document.getElementById("book-list").textContent, /Fresh Book/);
  assert.equal(document.getElementById("message").textContent, "");
  const cached = window.localStorage.getItem(CACHE_KEY);
  assert.ok(cached.includes("Fresh Book"));
  assert.ok(!cached.includes("example.test"), "e-resource URLs must never be cached");
});
