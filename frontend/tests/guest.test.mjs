import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, makeBooks, viewShown } from "./harness.mjs";

test("guest: hero search and public catalogue load first, staff areas stay hidden", async () => {
  const handler = (path) => {
    if (path.startsWith("/public/books")) return { body: makeBooks(3) };
    if (path.startsWith("/public/categories")) return { body: [] };
    return { status: 401, body: {} };
  };
  const { document, calls } = setupDom({ handler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("result-count").textContent === "3 books", "guest catalogue count");

  assert.equal(document.getElementById("message").textContent, "");
  assert.equal(document.getElementById("book-list").children.length, 3);
  for (const id of ["admin-panel", "patron", "dashboard", "user-box", "my-library", "circulation"]) {
    assert.equal(document.getElementById(id).hidden, true, id + " must be hidden for guests");
  }
  /* Guests land on the books, not a login wall: the hero carries the search
     box, the catalogue view is the active route, and sign-in is just a
     top-bar button opening a closed dialog. */
  assert.equal(document.querySelector(".hero #search-form"), document.getElementById("search-form"));
  assert.equal(viewShown(document, "view-catalogue"), true);
  assert.equal(document.getElementById("sign-in-button").hidden, false);
  assert.equal(document.getElementById("auth-dialog").hasAttribute("open"), false);
  assert.ok(!document.body.textContent.includes("▤"), "the placeholder hero icon is gone");
  assert.equal(document.getElementById("env-badge").textContent.trim(), "Local development");
  assert.ok(calls.length > 0 && calls.every(c => c.authorization === null), "guests must not send Authorization");
  assert.ok(calls.some(c => c.path.startsWith("/public/books")), "guests must use the public catalogue");
  assert.ok(!calls.some(c => c.path === "/books" || c.path.startsWith("/books?")), "guests must not call the staff catalogue");
  assert.ok(!calls.some(c => c.path.startsWith("/students") || c.path.startsWith("/dashboard")), "guests must not call staff endpoints");
});
