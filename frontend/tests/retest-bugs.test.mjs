/* Retest bugs (2026-12-17): borrow confirmation cache, dead Reject,
   cancel stale UI, Book Request Management overflow, teacher nav clip. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = p => readFileSync(new URL(p, import.meta.url), "utf8");

test("changed modules are cache-busted so live gets the confirmation", () => {
  const html = read("../index.html");
  assert.match(html, /js\/main\.js\?v=20261217-dataadd/);
  const main = read("../js/main.js");
  assert.match(main, /catalogue\.js\?v=20261217-dataadd/);
  assert.match(main, /library-requests\.js\?v=20261217-dataadd/);
  assert.match(main, /my-library\.js\?v=20261217-retest/);
  const catalogue = read("../js/catalogue.js");
  const fn = catalogue.slice(catalogue.indexOf("async function requestBorrow"));
  assert.ok(fn.indexOf("confirmAction") < fn.indexOf('api("/borrow-requests"'));
});

test("sign-out reset never destroys the decision form", () => {
  const js = read("../js/library-requests.js");
  const reset = js.slice(js.indexOf("export function resetLibraryRequestViews"));
  assert.doesNotMatch(reset, /"req-admin-decision"\]\.forEach/);
  assert.match(reset, /decision\.hidden = true/);
  // List Reject scrolls/focuses without waiting for history.
  assert.doesNotMatch(js, /await selectAdminRequest\(request\)/);
});

test("cancel cannot be overwritten by a stale refresh", () => {
  const js = read("../js/my-library.js");
  assert.match(js, /cancelledBorrowIds\.add\(id\)/);
  assert.match(js, /cancelledReservationIds\.add\(id\)/);
  assert.match(js, /seq !== myLibrarySeq/);
  assert.match(js, /status: "CANCELLED"/);
});

test("book request management table fits, actions visible", () => {
  const css = read("../css/library-requests.css");
  assert.match(css, /#view-request-management \.data-table \{[^}]*table-layout: fixed;[^}]*min-width: 0/);
  assert.doesNotMatch(css, /#view-request-management \.data-table \{ min-width: 980px/);
  assert.match(css, /td:nth-child\(7\) \{ width: 16%/);
});

test("signed-in nav wraps instead of clipping", () => {
  assert.match(read("../css/layout.css"),
    /\.topbar:has\(\.app-nav > :nth-child\(8\)\) \.app-nav \{[^}]*flex-wrap: wrap;[^}]*overflow: visible;/);
  assert.doesNotMatch(read("../css/mobile-fix.css"), /\.app-nav \{[^}]*overflow-x: auto/);
});

test("problem report reopen shows progress and result", () => {
  const js = read("../js/student-reports.js");
  assert.match(js, /actionButton\("Reopen", event => setStatus\(report\.id, "NEW", event\.currentTarget\)\)/);
  assert.match(js, /Report reopened \(Submitted\)/);
  assert.match(js, /Could not update report:/);
  assert.match(read("../js/main.js"), /student-reports\.js\?v=20261217-dataadd/);
});
