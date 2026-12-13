import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const js = readFileSync(new URL("../js/circulation.js", import.meta.url), "utf8");
test("issue form accepts student ID/member/email/name + accession or ISBN", () => {
  assert.match(html, /name="memberLookup"/);
  assert.match(html, /name="bookLookup"/);
  assert.match(html, /9780805309003/);
  assert.match(js, /issue-by-lookup/);
  assert.match(js, /fillIssueForm/);
  assert.match(js, /showToast\("Issue failed: "/);
});
