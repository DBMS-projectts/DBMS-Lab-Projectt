/* Book card Delete regression (2026-12-18): staff clicked Delete on the
   Sample Author duplicate and nothing visibly happened - the backend
   refused books with copies (FK) and the error only went to the page
   message line, off-screen from the card. Confirm must name title,
   ISBN and copies; a refused delete must toast the blocker; a
   successful delete removes the card and purges the saved catalogue. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setupDom, waitFor, basic, staffRoutes } from "./harness.mjs";

const read = p => readFileSync(new URL(p, import.meta.url), "utf8");

const SAMPLE = {
  id: 1, title: "Introduction to Computer Science", isbn: "9780000000001",
  publicationYear: 2024, categoryName: "Computer Science",
  authors: [{ id: 1, name: "Sample Author" }],
  availableCopies: 2, totalCopies: 2
};
const REAL = {
  id: 3, title: "Introduction To Computer Science", isbn: "KOHA-0003",
  publicationYear: 1993, categoryName: "Computer Science",
  authors: [{ id: 2, name: "V. K Jain" }],
  availableCopies: 1, totalCopies: 1
};

test("book delete: confirm names ISBN/copies, blocker toasts, success purges card+cache", async () => {
  const js = read("../js/catalogue.js");
  assert.match(js, /Permanently delete/);
  assert.match(js, /showToast\("Delete failed: " \+ error\.message\)/);
  assert.match(read("../js/main.js"),
    /catalogue\.js\?v=20261218-[a-z-]*bookdelete/);
  assert.doesNotMatch(js, /sparkle|twinkle|btn-stars/i);

  let books = [SAMPLE, REAL];
  let deleteCalls = 0;
  let blocked = true;
  const routes = staffRoutes({
    "/books/search": () => ({ body: {
      content: books, totalElements: books.length } }),
    "/public/catalogue-stats": () => ({ body: {
      total_books: books.length, available_copies: 3 } }),
    "/books/1": (path, init) => {
      assert.equal(init.method, "DELETE");
      deleteCalls++;
      if (blocked) return { status: 409, body: { detail:
        "Cannot delete \"Introduction to Computer Science\" "
        + "(ISBN 9780000000001): it has 2 borrowing record(s). "
        + "Books with circulation history cannot be deleted." } };
      books = books.filter(b => b.id !== 1);
      return { status: 204 };
    }
  });
  const { document, window } = setupDom({
    handler: routes, token: basic("librarian@iiuc.test", "secret")
  });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("user-box").hidden === false,
    "staff signed in");
  await waitFor(() => document.getElementById("book-list")
    .textContent.includes("Sample Author"), "sample card");

  const sampleCard = () => [...document.querySelectorAll("#book-list .book")]
    .find(card => card.textContent.includes("Sample Author"));
  const deleteButton = () => [...sampleCard().querySelectorAll("button")]
    .find(b => b.textContent === "Delete");
  assert.ok(deleteButton(), "Delete button present");
  assert.ok(deleteButton().classList.contains("btn-danger"));

  /* Cancel is safe: confirm names title, ISBN and copy count. */
  deleteButton().click();
  await waitFor(() => document.getElementById("confirm-dialog")
    .hasAttribute("open"), "confirm dialog");
  assert.match(document.getElementById("confirm-message").textContent,
    /Introduction to Computer Science.*9780000000001.*2 copies.*cannot be undone/s);
  document.getElementById("confirm-no").click();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(deleteCalls, 0);
  assert.ok(sampleCard(), "card stays after cancel");

  /* History-blocked: the blocker reaches a toast, card stays. */
  deleteButton().click();
  await waitFor(() => document.getElementById("confirm-dialog")
    .hasAttribute("open"), "confirm dialog again");
  document.getElementById("confirm-yes").click();
  await waitFor(() => document.getElementById("toast-region")
    .textContent.includes("2 borrowing record(s)"), "blocker toast");
  assert.equal(deleteCalls, 1);
  assert.ok(sampleCard(), "card stays when delete is refused");

  /* No history: deletes, card + saved catalogue cache purged. */
  blocked = false;
  deleteButton().click();
  await waitFor(() => document.getElementById("confirm-dialog")
    .hasAttribute("open"), "confirm dialog third time");
  document.getElementById("confirm-yes").click();
  await waitFor(() => deleteCalls === 2, "DELETE called again");
  await waitFor(() => !document.getElementById("book-list")
    .textContent.includes("Sample Author"), "sample card removed");
  assert.ok(document.getElementById("book-list")
    .textContent.includes("V. K Jain"), "real book stays");
  assert.match(document.getElementById("toast-region").textContent,
    /Deleted "Introduction to Computer Science"/);
  const savedCatalogue = Object.keys(window.localStorage)
    .filter(key => key.startsWith("lims.catalogueCache."))
    .map(key => window.localStorage.getItem(key)).join(" ");
  assert.ok(!savedCatalogue.includes("9780000000001"),
    "deleted book purged from saved catalogue cache");
});
