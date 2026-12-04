import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, makeBooks, fillAndSubmitLogin, openSignIn, viewShown } from "./harness.mjs";

test("member: login lands on #/loans and the router shows one view at a time", async () => {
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
  await waitFor(() => viewShown(document, "view-loans"), "loans view active");
  assert.equal(document.getElementById("view-reservations").classList.contains("view-off"), true);
  assert.equal(document.getElementById("view-catalogue").classList.contains("view-off"), true);
  assert.equal(document.getElementById("patron").hidden, true, "staff views stay gated off");
  await waitFor(() => document.getElementById("loans-empty").hidden === false, "friendly empty state for zero loans");
  assert.match(document.getElementById("loans-empty").textContent, /You have no loans yet/);
  assert.equal(document.querySelector('#app-nav a[aria-current="page"]').dataset.route, "loans");

  window.location.hash = "#/fines";
  await waitFor(() => viewShown(document, "view-fines-member"), "member fines view");
  assert.equal(document.getElementById("view-loans").classList.contains("view-off"), true, "previous view hides");

  window.location.hash = "#/students";
  await waitFor(() => viewShown(document, "view-loans"), "member falls back to an allowed view");
  assert.equal(document.getElementById("patron").hidden, true, "staff route is not reachable for members");
});


test("unlinked member account gets a clear state and never shows another member's rows", async () => {
  const me = { fullName: "Unlinked Member", email: "unlinked@iiuc.test", role: "STUDENT", memberId: null };
  const handler = path => {
    if (path === "/auth/me") return { body: me };
    if (path.startsWith("/books") || path.startsWith("/public/books")) return { body: makeBooks(1) };
    return { status: 404, body: { detail: "Unexpected request " + path } };
  };
  const { document } = setupDom({ handler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("result-count").textContent === "1 book", "catalogue loaded");
  openSignIn(document, "student");
  fillAndSubmitLogin(document, me.email, "secret123");
  await waitFor(() => document.getElementById("member-link-required").hidden === false, "unlinked account notice");
  assert.match(document.getElementById("member-link-required").textContent, /not connected to a library member record/i);
  assert.equal(document.getElementById("my-loans-body").children.length, 0);
  assert.equal(document.getElementById("view-loans").hidden, true);
});
