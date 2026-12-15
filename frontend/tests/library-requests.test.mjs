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
