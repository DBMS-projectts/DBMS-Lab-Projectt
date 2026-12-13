import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, basic, staffRoutes } from "./harness.mjs";

/* Regression: a student borrow request sent after the admin signed in
   must appear in the admin Borrow requests queue when staff open the
   Circulation desk - without a reload/relogin. The queue previously
   only loaded on auth:changed, and fetch errors were swallowed as an
   empty list. */
test("qa: admin borrow queue refreshes on opening Circulation", async () => {
  let requests = [];
  const routes = staffRoutes({
    "/borrow-requests": () => ({ body: requests }),
    "/borrowings": () => ({ body: [] }),
    "/borrowings/returned": () => ({ body: [] })
  });
  const { document, window } = setupDom({
    handler: routes,
    token: basic("librarian@iiuc.test", "secret")
  });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("user-box").hidden === false, "staff signed in");
  await waitFor(() => document.getElementById("desk-requests-empty").hidden === false,
    "queue starts empty");

  /* Student sends a request while the admin session is already open. */
  requests = [{
    id: 5, memberId: 9, memberName: "Sam Student", studentId: "C251040",
    bookId: 3, bookTitle: "Algorithms", status: "PENDING",
    requestedAt: "2026-12-13 21:00:00"
  }];

  window.location.hash = "#/catalogue";
  await waitFor(() => window.location.hash === "#/catalogue", "catalogue route");
  window.location.hash = "#/circulation";
  await waitFor(() => document.getElementById("desk-requests-body").children.length === 1,
    "new borrow request appears in admin queue");
  const row = document.getElementById("desk-requests-body").children[0];
  assert.match(row.textContent, /Sam Student/);
  assert.match(row.textContent, /Algorithms/);
  assert.match(row.textContent, /PENDING/);
  assert.equal(document.getElementById("desk-requests-count").textContent, "1");
  assert.match(row.textContent, /Approve & issue/);
});

