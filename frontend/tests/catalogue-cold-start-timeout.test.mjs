/* Cold start with no saved catalogue: clear waking message, bounded
   retries with backoff, then Unavailable + Retry — never infinite
   "Loading catalogue…". */
import test from "node:test";
import assert from "node:assert/strict";
import { setupDom } from "./harness.mjs";

let searchCalls = 0;
const { document } = setupDom({
  handler: async path => {
    if (path.startsWith("/public/books/search")) searchCalls++;
    return new Promise(() => {}); /* backend never answers */
  }
});
globalThis.__LIMS_COLD_START_TIMING__ = { timeouts: [30, 30, 30], backoffs: [5, 5] };
const { loadBooks } = await import("../js/catalogue.js");

test("waking message, retries, then a bounded failure state", async () => {
  const loading = loadBooks();
  assert.match(document.getElementById("message").textContent,
    /server is waking up.*up to about 60 seconds/);
  assert.equal(document.getElementById("result-count").textContent, "Waking server…");
  await loading;
  assert.equal(searchCalls, 3, "one try per timeout slot, with backoff between");
  assert.equal(document.getElementById("result-count").textContent, "Unavailable");
  assert.match(document.getElementById("message").textContent,
    /Could not load the catalogue after about 60 seconds/);
  assert.equal(document.getElementById("catalogue-retry").hidden, false);
  assert.equal(document.getElementById("home-stat-books").textContent, "—");
});
