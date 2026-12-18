/* Polish pass: staff panels with no data hide their tables and show a single
   one-line English empty message; un-queried panels show a prompt line only. */
import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, fillAndSubmitLogin, openSignIn, viewShown, staffRoutes } from "./harness.mjs";

const BANGLISH = /\b(nai|khujo|koro|dao|bhul|ache|hobe|jabe|amar|koyta|koto|jiggesh|niyom|poro|boi|kono|lagbe)\b/i;
const wrapOf = (document, bodyId) => document.getElementById(bodyId).closest(".table-scroll");

test("polish: staff panels with empty data show one-line messages instead of empty tables", async () => {
  const handler = staffRoutes({
    "/students": () => ({ body: { number: 0, totalPages: 0, totalElements: 0, first: true, last: true, content: [] } }),
    "/departments": () => ({ body: [] }),
    "/dashboard/departments": () => ({ body: { totalStudents: 0, linkedStudents: 0, unlinkedStudents: 0,
      activeDepartments: 0, totalDepartments: 0, departments: [] } })
  });
  const { document, window } = setupDom({ handler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("sign-in-button").hidden === false, "start screen");

  openSignIn(document, "admin");
  fillAndSubmitLogin(document, "librarian@iiuc.test", "secret123");
  await waitFor(() => document.getElementById("user-box").hidden === false, "signed-in state");
  await waitFor(() => window.location.hash === "#/circulation", "circulation landing route");

  // Circulation desk: no active loans -> message only, no empty table.
  await waitFor(() => document.getElementById("desk-loans-empty").hidden === false, "desk loans empty message");
  assert.equal(document.getElementById("desk-loans-empty").textContent, "No active loans. Issued books will appear here.");
  assert.equal(wrapOf(document, "desk-loans-body").hidden, true, "desk loans table hides when empty");

  // Member fines auto-loads every fine; with none, one empty line only.
  await waitFor(() => document.getElementById("desk-fines-empty").textContent.includes("No fines yet."),
    "desk fines empty message after auto-load");
  assert.equal(document.getElementById("desk-fines-empty").hidden, false, "desk fines empty line shows");
  assert.equal(wrapOf(document, "desk-fines-body").hidden, true, "desk fines table hidden when no fines");
  assert.equal(document.getElementById("report-empty").hidden, false, "report prompt shows before viewing");
  assert.equal(wrapOf(document, "report-body").hidden, true, "report table hidden before viewing");

  // Patron panel: every empty table swaps for its one-line message.
  window.location.hash = "#/students";
  await waitFor(() => viewShown(document, "patron"), "patron view");
  await waitFor(() => document.getElementById("student-table-empty").hidden === false, "students empty message");
  assert.equal(wrapOf(document, "student-table-body").hidden, true, "student table hides when empty");
  await waitFor(() => document.getElementById("dept-table-empty").hidden === false, "departments empty message");
  assert.equal(wrapOf(document, "dept-table-body").hidden, true, "departments table hides when empty");
  await waitFor(() => document.getElementById("dept-analytics-empty").hidden === false, "analytics empty message");
  assert.equal(wrapOf(document, "dept-analytics-body").hidden, true, "analytics table hides when empty");
  await waitFor(() => document.getElementById("import-history-empty").hidden === false, "import history empty message");
  assert.equal(wrapOf(document, "import-history-body").hidden, true, "import history table hides when empty");

  assert.doesNotMatch(document.body.textContent, BANGLISH, "no Banglish text anywhere on the page");
});
