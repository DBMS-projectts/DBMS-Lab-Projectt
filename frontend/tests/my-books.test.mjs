/* My Books: nav label, issue/deadline/days-left columns, renew option. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = p => readFileSync(new URL(p, import.meta.url), "utf8");
test("My Books nav and page for student/teacher members", () => {
  assert.match(read("../js/router.js"), /"My Books"/);
  const html = read("../index.html");
  for (const s of ["My Books","Issue date","Deadline (due date)","Days left / expired","Borrowed books"])
    assert.ok(html.includes(s), s);
  const lib = read("../js/my-library.js");
  assert.match(lib, /Expired .* ago/);
  assert.match(lib, /days.* left/);
  assert.match(lib, /Renew \(/);
  assert.match(lib, /MAX_RENEWALS = 2/);
});
