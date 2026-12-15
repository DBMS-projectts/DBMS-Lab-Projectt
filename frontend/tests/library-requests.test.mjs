/* Request & Feedback: four distinct statuses, member + admin views,
   no star/sparkle effects. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = p => readFileSync(new URL(p, import.meta.url), "utf8");

test("member Request & Feedback + My Requests, admin Request Management", () => {
  const html = read("../index.html");
  for (const s of ["Request &amp; Feedback", "Request a New Book",
      "Report a Library Issue", "My Requests", "Request Management",
      "Waiting for admin review", "Rejected by Admin",
      "Automatically Rejected"]) {
    assert.ok(html.includes(s) || read("../js/library-requests.js").includes(s), s);
  }
  const router = read("../js/router.js");
  assert.match(router, /"Request & Feedback"/);
  assert.match(router, /"Request Management"/);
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
