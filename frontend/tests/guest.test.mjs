import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, makeBooks } from "./harness.mjs";

test("guest: public catalogue loads without credentials, staff areas stay hidden", async () => {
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
  assert.equal(document.getElementById("role-picker").hidden, false);
  assert.equal(document.getElementById("env-badge").textContent.trim(), "Local development");
  assert.ok(calls.length > 0 && calls.every(c => c.authorization === null), "guests must not send Authorization");
  assert.ok(calls.some(c => c.path.startsWith("/public/books")), "guests must use the public catalogue");
  assert.ok(!calls.some(c => c.path === "/books" || c.path.startsWith("/books?")), "guests must not call the staff catalogue");
  assert.ok(!calls.some(c => c.path.startsWith("/students") || c.path.startsWith("/dashboard")), "guests must not call staff endpoints");
});
