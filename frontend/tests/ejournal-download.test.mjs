import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor } from "./harness.mjs";

test("e-journal portal shows publisher access, not a fake download", async () => {
  const resources = [
    { id: 647, title: "Cambridge University Press — Journals", isbn: "IIUC-J009",
      publicationYear: 2026, categoryName: "e-Journals", authors: [],
      availableCopies: 1, totalCopies: 1,
      contentAvailable: true, downloadAvailable: false },
    { id: 648, title: "Frankenstein", isbn: "E-9", publicationYear: 2024,
      categoryName: "e-Books", authors: [], availableCopies: 0, totalCopies: 0,
      contentAvailable: true, downloadAvailable: true }
  ];
  const handler = (path) => {
    if (path.startsWith("/public/books")) return { body: resources };
    if (path.startsWith("/public/categories")) return { body: [
      { category_id: 34, category_name: "e-Journals" },
      { category_id: 2, category_name: "e-Books" }] };
    if (path.startsWith("/public/catalogue-stats")) return { body: {
      total_books: 2, available_copies: 2 } };
    return { status: 401, body: {} };
  };
  const { document, window } = setupDom({ handler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("result-count").textContent
    .includes("Showing"), "initial catalogue");
  window.location.hash = "#/eresources";
  window.dispatchEvent(new window.HashChangeEvent("hashchange"));
  await waitFor(() => document.getElementById("result-count").textContent
    .includes("2 e-resources"), "e-resources list");
  const cards = [...document.querySelectorAll("#book-list .book")];
  const journal = cards.find(c => c.textContent.includes("Cambridge"));
  const ebook = cards.find(c => c.textContent.includes("Frankenstein"));
  assert.ok(journal.textContent.includes("Publisher access"));
  assert.ok(!journal.textContent.includes("Sign in to download"));
  assert.ok(ebook.textContent.includes("Sign in to download"),
    "real e-book download stays");
});
