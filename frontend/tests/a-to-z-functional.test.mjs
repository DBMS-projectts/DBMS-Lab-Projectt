/* A-to-Z live-test regressions (2026-12-15): guest borrow prompt,
   staff controls stripped synchronously on sign-out, unknown-hash
   not-found view, e-Resources heading scope. */
import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, fillAndSubmitLogin, openSignIn, dialogOpen, viewShown, staffRoutes } from "./harness.mjs";

const BOOKS = [
  { id: 1, title: "Clean Code", isbn: "ISBN-1", publicationYear: 2008,
    categoryName: "Computer Science", authors: [{ id: 1, name: "A. Author" }],
    availableCopies: 2, totalCopies: 3 },
  { id: 2, title: "Databases", isbn: "ISBN-2", publicationYear: 2020,
    categoryName: "Database Management", authors: [{ id: 2, name: "B. Writer" }],
    availableCopies: 0, totalCopies: 1 }
];

test("a-to-z: guest prompt, logout strips staff controls, 404 route, eresources heading", async () => {
  const handler = staffRoutes({
    "/books": () => ({ body: BOOKS }),
    "/public/books": () => ({ body: BOOKS }),
    "/public/catalogue-stats": () => ({ body: { total_books: 2, available_copies: 2 } })
  });
  const { document, window } = setupDom({ handler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("book-list").children.length === 2, "guest catalogue");

  /* B1 guest baseline: no Add-a-book form, no Delete buttons. */
  assert.equal(document.getElementById("admin-panel").hidden, true);
  assert.equal(document.querySelectorAll("#book-list .btn-danger").length, 0);

  /* B2: guest Request to borrow opens the sign-in dialog (not a toast
     hidden under the book dialog). */
  const request = [...document.querySelectorAll("#book-list button")]
    .find(b => b.textContent === "Request to borrow");
  assert.ok(request, "guest sees Request to borrow");
  request.click();
  await waitFor(() => dialogOpen(document), "sign-in dialog opens for guest borrow");
  document.getElementById("auth-close").click();

  /* B4: unknown hash shows the not-found view, not the previous page. */
  window.location.hash = "#/nonexistent-test-route";
  await waitFor(() => viewShown(document, "view-not-found"), "not-found view");
  assert.equal(viewShown(document, "view-catalogue"), false);

  /* B4: #/eresources heading says e-Resources, not Book catalogue. */
  window.location.hash = "#/eresources";
  await waitFor(() => document.getElementById("catalogue-title").textContent.startsWith("e-Resources"),
    "e-Resources heading");

  /* Staff sign-in: admin panel + Delete buttons appear for staff. */
  window.location.hash = "#/catalogue";
  openSignIn(document, "admin");
  fillAndSubmitLogin(document, "librarian@iiuc.test", "secret123");
  await waitFor(() => document.getElementById("user-box").hidden === false, "staff signed in");
  await waitFor(() => document.querySelectorAll("#book-list .btn-danger").length === 2,
    "staff Delete buttons render");
  assert.equal(document.getElementById("admin-panel").hidden, false);

  /* B1: sign-out strips staff controls synchronously, in the same tick,
     before any async catalogue reload can land. */
  document.getElementById("logout-button").click();
  assert.equal(document.getElementById("admin-panel").hidden, true,
    "admin panel hidden immediately on logout");
  assert.equal(document.querySelectorAll("#book-list .btn-danger").length, 0,
    "Delete buttons removed immediately on logout");

  /* And they stay gone after the guest reload settles. */
  await waitFor(() => document.getElementById("book-list").children.length === 2, "guest reload");
  assert.equal(document.getElementById("admin-panel").hidden, true);
  assert.equal(document.querySelectorAll("#book-list .btn-danger").length, 0);
});
