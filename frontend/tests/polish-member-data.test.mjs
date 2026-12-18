/* Polish pass: member views WITH data show the table and no empty card. */
import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, makeBooks, fillAndSubmitLogin, openSignIn, viewShown } from "./harness.mjs";

const BANGLISH = /\b(nai|khujo|koro|dao|bhul|ache|hobe|jabe|amar|koyta|koto|jiggesh|niyom|poro|boi|kono|lagbe)\b/i;
const wrapOf = (document, bodyId) => document.getElementById(bodyId).closest(".table-scroll");

test("polish: member with a loan, a fine and a reservation sees tables, not empty cards", async () => {
  const me = { fullName: "Mina Member", email: "mina@ugrad.iiuc.ac.bd", role: "STUDENT", memberId: 5 };
  const handler = (path) => {
    if (path === "/auth/me") return { body: me };
    if (path.startsWith("/books")) return { body: makeBooks(2) };
    if (path === "/borrowings/my") return { body: [
      { bookTitle: "Database System Concepts", accessionNumber: "ACC-0001", issueDate: "2026-01-01", dueDate: "2026-01-15", status: "ACTIVE", renewalCount: 0 }
    ] };
    if (path === "/fines/my") return { body: [
      { fine_id: 4, title: "Clean Code", fine_amount: 25, total_paid: 0, balance_due: 25, fine_status: "UNPAID",
        issueDate: "2026-10-24", dueDate: "2026-11-08", returnDate: "2026-12-03",
        lateDays: 25, finePerDay: "1.00" }
    ] };
    if (path === "/reservations/my") return { body: [
      { reservation_id: 3, book_id: 7, title: "Clean Code", reservation_date: "2026-01-10", reservation_status: "PENDING" }
    ] };
    if (path.startsWith("/public/books")) return { body: makeBooks(2) };
    return { status: 404, body: { detail: "No route " + path } };
  };
  const { document, window } = setupDom({ handler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("result-count").textContent === "2 books", "guest catalogue loaded");
  openSignIn(document, "student");
  fillAndSubmitLogin(document, "mina@ugrad.iiuc.ac.bd", "secret123");

  await waitFor(() => window.location.hash === "#/loans", "member default route");
  await waitFor(() => document.getElementById("my-loans-body").children.length === 1, "loan row renders");
  assert.equal(document.getElementById("loans-empty").hidden, true, "loans empty card hides when data exists");
  assert.equal(wrapOf(document, "my-loans-body").hidden, false, "loans table shows when data exists");
  assert.match(document.getElementById("my-loans-body").textContent, /Database System Concepts/);

  window.location.hash = "#/reservations";
  await waitFor(() => viewShown(document, "view-reservations"), "reservations view");
  assert.equal(document.getElementById("my-reservations-body").children.length, 1, "reservation row renders");
  assert.equal(document.getElementById("reservations-empty").hidden, true, "reservations empty card hides");
  assert.match(document.getElementById("my-reservations-body").textContent, /Clean Code/);
  assert.match(document.getElementById("my-reservations-body").textContent, /PENDING/);
  assert.match(document.getElementById("my-reservations-body").textContent, /Cancel/, "pending reservation offers cancel");
  assert.equal(wrapOf(document, "my-reservations-body").hidden, false, "reservations table shows");

  window.location.hash = "#/fines";
  await waitFor(() => viewShown(document, "view-fines-member"), "fines view");
  assert.equal(document.getElementById("my-fines-body").children.length, 1, "fine row renders");
  assert.equal(document.getElementById("fines-empty").hidden, true, "fines empty card hides");
  assert.match(document.getElementById("my-fines-body").textContent, /Clean Code/);
  assert.match(document.getElementById("my-fines-body").textContent, /Issued 24 Oct 2026/);
  assert.match(document.getElementById("my-fines-body").textContent, /Due 08 Nov 2026/);
  assert.match(document.getElementById("my-fines-body").textContent, /Returned 03 Dec 2026/);
  assert.match(document.getElementById("my-fines-body").textContent,
    /25 days late \u00d7 1\.00 BDT\/day = 25\.00 BDT/);
  assert.doesNotMatch(document.getElementById("my-fines-body").textContent, /undefined/);
  assert.match(document.getElementById("my-fine-total").textContent, /25/, "unpaid total sums balance_due");
  assert.equal(wrapOf(document, "my-fines-body").hidden, false, "fines table shows");

  assert.doesNotMatch(document.body.textContent, BANGLISH, "no Banglish text anywhere on the page");
});
