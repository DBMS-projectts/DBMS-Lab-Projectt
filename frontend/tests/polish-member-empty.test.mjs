/* Polish pass: member views with no data show ONE English empty state each —
   the card, never the card plus an empty table — and no Banglish remains. */
import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, makeBooks, fillAndSubmitLogin, openSignIn, viewShown } from "./harness.mjs";

const BANGLISH = /\b(nai|khujo|koro|dao|bhul|ache|hobe|jabe|amar|koyta|koto|jiggesh|niyom|poro|boi|kono|lagbe)\b/i;
const wrapOf = (document, bodyId) => document.getElementById(bodyId).closest(".table-scroll");

test("polish: member with no loans, reservations or fines sees single English empty states", async () => {
  const me = { fullName: "Mina Member", email: "mina@ugrad.iiuc.ac.bd", role: "STUDENT", memberId: 5 };
  const handler = (path) => {
    if (path === "/auth/me") return { body: me };
    if (path.startsWith("/books")) return { body: makeBooks(2) };
    if (path === "/borrowings/my") return { body: [] };
    if (path === "/fines/my") return { body: { unpaidTotal: 0, fines: [] } };
    if (path === "/reservations/my") return { body: [] };
    if (path.startsWith("/public/books")) return { body: makeBooks(2) };
    return { status: 404, body: { detail: "No route " + path } };
  };
  const { document, window } = setupDom({ handler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("result-count").textContent === "2 books", "guest catalogue loaded");
  openSignIn(document, "student");
  fillAndSubmitLogin(document, "mina@ugrad.iiuc.ac.bd", "secret123");

  await waitFor(() => window.location.hash === "#/loans", "member default route");
  await waitFor(() => document.getElementById("loans-empty").hidden === false, "loans empty card shows");
  const loansEmpty = document.getElementById("loans-empty");
  assert.match(loansEmpty.textContent, /You have no loans yet\./);
  assert.equal(loansEmpty.querySelector("a.btn").textContent, "Browse books");
  assert.equal(wrapOf(document, "my-loans-body").hidden, true, "loans table hides when empty");
  assert.equal(document.getElementById("my-loans-body").children.length, 0, "no placeholder row in the loans table");

  window.location.hash = "#/reservations";
  await waitFor(() => viewShown(document, "view-reservations"), "reservations view");
  await waitFor(() => document.getElementById("reservations-empty").hidden === false, "reservations empty card shows");
  assert.match(document.getElementById("reservations-empty").textContent, /You have no reservations yet\./);
  assert.equal(wrapOf(document, "my-reservations-body").hidden, true, "reservations table hides when empty");

  window.location.hash = "#/fines";
  await waitFor(() => viewShown(document, "view-fines-member"), "fines view");
  await waitFor(() => document.getElementById("fines-empty").hidden === false, "fines empty card shows");
  assert.match(document.getElementById("fines-empty").textContent, /You have no fines\./);
  assert.equal(wrapOf(document, "my-fines-body").hidden, true, "fines table hides when empty");

  assert.doesNotMatch(document.body.textContent, BANGLISH, "no Banglish text anywhere on the page");
});
