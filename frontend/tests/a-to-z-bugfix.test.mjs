/* A-to-Z live-test bug fixes (2026-12-17): decision controls, borrow
   confirmation, filter loading, cancel row, guest gate, rejection
   textarea, General category, masked member password, dashboard scope. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = p => readFileSync(new URL(p, import.meta.url), "utf8");

test("waiting book requests are decidable from list and detail", () => {
  const js = read("../js/library-requests.js");
  assert.match(js, /request\.status === "PENDING"[\s\S]*actionButton\("Approve"/);
  assert.match(js, /actionButton\("Reject"/);
  // Decision panel shows before slow detail/history loads.
  assert.ok(js.indexOf('panel.hidden = request.status !== "PENDING"')
    < js.indexOf('await renderDetail($("req-admin-detail")'));
});

test("request to borrow confirms first and disables after sending", () => {
  const js = read("../js/catalogue.js");
  const fn = js.slice(js.indexOf("async function requestBorrow"));
  assert.ok(fn.indexOf("confirmAction") < fn.indexOf('api("/borrow-requests"'));
  assert.match(fn, /button\.disabled = true; button\.textContent = "Request sent"/);
});

test("filters show loading and drop stale responses", () => {
  assert.match(read("../js/library-requests.js"), /Loading requests…/);
  const reports = read("../js/student-reports.js");
  assert.match(reports, /Loading problem reports…/);
  assert.match(reports, /studentReportsSeq/);
  assert.match(reports, /setTimeout\(refreshStudentReports, 400\)/);
});

test("cancel updates the row immediately, guest member route gates", () => {
  assert.match(read("../js/my-library.js"), /markRowCancelled/);
  assert.match(read("../js/my-library.js"), /"CANCELLED"/);
  const router = read("../js/router.js");
  assert.match(router, /lastGuestGateAt/);
  assert.match(router, /sign-in-button/);
});

test("rejection textarea readable, General filter, password masked", () => {
  const css = read("../css/components.css");
  assert.match(css, /#report-reject-dialog textarea \{[^}]*min-height: 140px/);
  const html = read("../index.html");
  assert.ok(html.includes('<option value="GENERAL">General</option>'));
  // Both create-member password fields stay masked.
  assert.equal(html.match(/name="password" type="password"/g).length >= 2, true);
  assert.doesNotMatch(html, /name="password" type="text"/);
});

test("dashboard books label states e-resources scope", () => {
  assert.match(read("../js/dashboard.js"), /Books \(incl\. e-resources\)/);
});

test("problem reports table columns are not squeezed", () => {
  const css = read("../css/library-requests.css");
  assert.match(css, /#view-student-reports \.reports-table \{[^}]*table-layout: fixed; min-width: 1180px/);
  assert.match(css, /td:nth-child\(7\) \{ width: 240px/);
  assert.match(css, /\.report-from-email \{ word-break: break-all/);
  assert.match(read("../js/student-reports.js"), /rejection-details/);
  assert.match(read("../js/library-requests.js"), /rejection-details/);
});
