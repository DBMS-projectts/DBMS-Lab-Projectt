/* Copy-detail speed regression (2026-12-18): live detail fetch took
   ~2.2 s on every open, dialog stuck on "Loading copy details...".
   Cards must prefetch on hover/focus, clicks must open from cache
   with no spinner, and repeat opens must not refetch within TTL. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setupDom, waitFor } from "./harness.mjs";

const read = p => readFileSync(new URL(p, import.meta.url), "utf8");
const BOOK = {
  id: 7, title: "Fast Book", isbn: "KOHA-0007", publicationYear: 2001,
  categoryName: "Computer Science", authors: [{ id: 1, name: "A. Author" }],
  availableCopies: 4, totalCopies: 4
};

test("copy details: hover prefetch, instant cached open, no refetch in TTL", async () => {
  const js = read("../js/catalogue.js");
  assert.match(js, /pointerenter.*prefetchBookDetail/);
  assert.match(js, /focusin.*prefetchBookDetail/);
  assert.match(read("../js/main.js"), /catalogue\.js\?v=20261218-[a-z-]*copydetailfast/);
  assert.doesNotMatch(js, /sparkle|twinkle|btn-stars/i);

  let detailCalls = 0;
  const handler = (path) => {
    const pathOnly = path.split("?")[0];
    if (pathOnly === "/public/books/search") {
      return { body: { content: [BOOK], totalElements: 1 } };
    }
    if (pathOnly === "/public/books/7") {
      detailCalls++;
      return { body: { book: BOOK, copies: [
        { id: 1, accessionNumber: "IIUC-200007", copyStatus: "AVAILABLE", conditionStatus: "GOOD" },
        { id: 2, accessionNumber: "IIUC-200008", copyStatus: "BORROWED", conditionStatus: "GOOD" }
      ] } };
    }
    if (pathOnly === "/public/catalogue-stats") {
      return { body: { total_books: 1, available_copies: 4 } };
    }
    if (pathOnly === "/public/categories") return { body: [] };
    if (pathOnly === "/public/publishers") return { body: [] };
    return { status: 401, body: {} };
  };
  const { document, window } = setupDom({ handler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("book-list")
    .textContent.includes("Fast Book"), "book card");
  const card = document.querySelector("#book-list .book");
  assert.equal(detailCalls, 0, "no detail fetch before hover");

  card.dispatchEvent(new window.Event("pointerenter", { bubbles: true }));
  await waitFor(() => detailCalls === 1, "hover prefetch");
  /* Second hover within TTL must not refetch. */
  card.dispatchEvent(new window.Event("pointerenter", { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(detailCalls, 1, "prefetch deduped within TTL");

  card.querySelector(".book-title-button").click();
  await waitFor(() => document.getElementById("book-dialog")
    .hasAttribute("open"), "detail dialog");
  const body = document.getElementById("book-detail-body");
  assert.ok(body.textContent.includes("IIUC-200007"), "copies shown");
  assert.ok(!body.textContent.includes("Loading copy details"),
    "no spinner on prefetched open");
  assert.equal(detailCalls, 1, "click served from prefetch cache");
});
