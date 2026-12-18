/* Request & Feedback: four distinct statuses, member + admin views,
   no star/sparkle effects. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = p => readFileSync(new URL(p, import.meta.url), "utf8");

test("member Book Requests + My Book Requests, admin Book Request Management", () => {
  const html = read("../index.html");
  for (const s of ["Book Requests", "Request a New Book",
      "My Book Requests", "Book Request Management",
      "Waiting for admin review", "Rejected by Admin",
      "Automatically Rejected"]) {
    assert.ok(html.includes(s) || read("../js/library-requests.js").includes(s), s);
  }
  const router = read("../js/router.js");
  assert.match(router, /"Book Requests"/);
  assert.match(router, /"Book Request Management"/);
  // Duplicate issue flow removed: problems go to Problem Report, old
  // ISSUE requests surface as historical Problem Reports, not here.
  assert.ok(!html.includes("Report a Library Issue"));
  assert.ok(!html.includes('id="issue-request-form"'));
  assert.ok(html.includes("Problem Report"));
  assert.ok(html.includes('name="category"'));
  assert.match(router, /"Problem Report"/);
  assert.ok(!read("../js/library-requests.js").includes("Library issue (old)"));
  assert.ok(!html.includes('id="req-admin-type"'));
  const reports = read("../js/student-reports.js");
  for (const s of ["Submitted", "Under Review", "Resolved", "Historical library issue"])
    assert.ok(reports.includes(s) || html.includes(s), s);
  assert.ok(!reports.includes("Not solved"));
  assert.ok(html.includes('id="student-reports-category"'));
  assert.ok(html.includes('id="student-reports-search"'));
});

test("four statuses stay distinct in UI code", () => {
  const js = read("../js/library-requests.js");
  for (const s of ["PENDING", "APPROVED", "REJECTED_BY_ADMIN", "AUTO_REJECTED"])
    assert.ok(js.includes(s), s);
  assert.match(js, /\/requests\/my/);
  assert.match(js, /confirmAction/);
  assert.doesNotMatch(js, /sparkle|twinkle|btn-stars/i);
  assert.doesNotMatch(read("../css/library-requests.css"), /sparkle|twinkle/i);
});

test("live-test bug regressions stay fixed", () => {
  const html = read("../index.html");
  const js = read("../js/library-requests.js");
  // B2: My Requests tbody id must not duplicate the borrow-requests id.
  assert.equal(html.match(/id="my-requests-body"/g).length, 1);
  assert.ok(html.includes('id="my-library-requests-body"'));
  assert.ok(js.includes('$("my-library-requests-body")'));
  // B7: no preselected rejection reason; approve confirm is primary.
  assert.ok(html.includes('<option value="" selected>Select a reason</option>'));
  assert.match(js, /"primary"/);
  // B5: logout reset is wired.
  assert.match(js, /resetLibraryRequestViews/);
  assert.match(read("../js/main.js"), /resetLibraryRequestViews/);
});

test("round-2: admin load serialized, header nav wraps, no migration hint", () => {
  const js = read("../js/library-requests.js");
  // B1: one admin load at a time, stats sequential, longer debounce.
  assert.match(js, /adminLoadInFlight/);
  assert.match(js, /adminLoadQueued/);
  assert.doesNotMatch(js, /Promise\.all\(\[\s*api\("\/requests"/);
  assert.match(js, /setTimeout\(refreshRequestManagement, 600\)/);
  assert.doesNotMatch(js, /migration 022 may not have been run/);
  // B2: at <=1180px nav wraps to a second row, never horizontal scroll.
  const layout = read("../css/layout.css");
  const block = layout.slice(layout.indexOf("@media (max-width: 1180px)"));
  assert.match(block, /\.app-nav \{[^}]*flex-wrap: wrap/);
  assert.doesNotMatch(block.slice(0, block.indexOf("@media (max-width: 600px)")),
    /overflow-x: auto/);
});

test("Book Requests + Problem Report share motion, reduced-motion safe", () => {
  const css = read("../css/library-requests.css");
  for (const sel of ["#view-library-requests:not(.view-off) > *",
      "#view-student-report:not(.view-off) > *",
      "#view-student-reports:not(.view-off) > *",
      "#view-student-report form.form-grid:hover",
      "#my-reports-body tr", "#student-reports-body tr",
      ".report-status"])
    assert.ok(css.includes(sel), sel);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*#view-student-report > \*/);
  assert.doesNotMatch(css, /sparkle|twinkle|btn-stars/i);
});

test("decide shows success/failure toast, rejected row cannot silently stay Waiting", () => {
  const js = read("../js/library-requests.js");
  // Success and failure are both announced, not just a hidden panel /
  // small inline message (live report 2026-12-18).
  assert.match(js, /showToast\(action === "approve"/);
  assert.match(js, /" rejected\."/);
  assert.match(js, /Could not " \+ action/);
  // After a decision the list reloads from the server (no cached rows
  // in this module), and a 409 already-decided also refreshes.
  assert.match(js, /await refreshRequestManagement\(\);\s*await selectAdminRequest\(updated\)/);
  assert.match(js, /error\.status === 409/);
  // No cached request rows in this module; localStorage is only the
  // bell-cache purge for a deleted request (#236).
  assert.doesNotMatch(js, /sessionStorage/);
  assert.match(js, /limsNotifyCache:/);
});
