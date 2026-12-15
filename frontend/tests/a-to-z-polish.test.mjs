/* A-to-Z live-test polish regressions (2026-12-15): e-Resources stats
   scope/labels, Show-more wording, empty-table headers, Mark-all-read
   visibility, e-resource without a link. */
import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, makeBooks } from "./harness.mjs";

test("a-to-z polish: stats scope, show-more wording, empty tables, notify, missing link", async () => {
  const physical = makeBooks(60).map(b => ({ ...b, availableCopies: 1, totalCopies: 2 }));
  const ebooks = [
    { id: 901, title: "Ebook With Link", isbn: "E-1", publicationYear: 2024,
      categoryName: "e-Books", authors: [], availableCopies: 0, totalCopies: 0,
      contentAvailable: true, downloadAvailable: false },
    { id: 902, title: "Ebook Without Link", isbn: "E-2", publicationYear: 2024,
      categoryName: "e-Books", authors: [], availableCopies: 0, totalCopies: 0,
      contentAvailable: false, downloadAvailable: false }
  ];
  const handler = (path) => {
    if (path.startsWith("/public/books")) return { body: [...physical, ...ebooks] };
    if (path.startsWith("/public/categories")) return { body: [
      { category_id: 1, category_name: "Science" },
      { category_id: 2, category_name: "e-Books" }] };
    if (path.startsWith("/public/catalogue-stats")) {
      return { body: path.includes("collection=eresources")
        ? { total_books: 2, available_copies: 2064 }
        : { total_books: 60, available_copies: 60 } };
    }
    return { status: 401, body: {} };
  };
  const { document, window } = setupDom({ handler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("result-count").textContent === "Showing 48 of 60 books",
    "physical catalogue first page");

  /* B5: clear Show-more wording. */
  assert.equal(document.getElementById("catalogue-more").textContent, "Show 12 more (12 remaining)");

  /* B6: member/admin tables start hidden — no bare headers before data. */
  assert.equal(document.getElementById("my-loans-body").closest(".table-scroll").hidden, true);
  assert.equal(document.getElementById("desk-loans-body").closest(".table-scroll").hidden, true);

  /* B7: Mark all read hidden while there are no notifications. */
  assert.equal(document.getElementById("notify-read-all").hidden, true);

  /* B5: e-Resources scope — heading, count noun, hero stats without
     physical copies, stats-bar labels. */
  window.location.hash = "#/eresources";
  await waitFor(() => document.getElementById("result-count").textContent === "Showing 2 of 2 e-resources",
    "e-resources count");
  await waitFor(() => document.getElementById("hero-stats").textContent.includes("e-resources"),
    "e-resources hero stats");
  assert.equal(document.getElementById("hero-stats").textContent, "2 e-resources in the catalogue");
  assert.equal(document.getElementById("home-stat-books-label").textContent, "e-Resources in catalogue");
  assert.equal(document.getElementById("home-stat-copies-label").textContent, "Available online");

  /* B7: e-book with a link offers sign-in; without any link it says so. */
  const cards = [...document.querySelectorAll("#book-list .book")];
  const withLink = cards.find(c => c.textContent.includes("Ebook With Link"));
  const withoutLink = cards.find(c => c.textContent.includes("Ebook Without Link"));
  assert.ok(withLink.textContent.includes("Sign in to read"));
  assert.ok(withoutLink.textContent.includes("Link not available yet"));
});
