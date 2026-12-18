/* Department/session cell: department once, session once, full year.
   Regression for "CSE · CSE Spring 202" (duplicated department, year
   truncated by nowrap + overflow clip) in Active loans. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const circulation = readFileSync(new URL("../js/circulation.js", import.meta.url), "utf8");
const myLibrary = readFileSync(new URL("../js/my-library.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../css/mobile-fix.css", import.meta.url), "utf8");
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const main = readFileSync(new URL("../js/main.js", import.meta.url), "utf8");

test("session derives from student ID, stored batch cannot duplicate dept", () => {
  /* C251035 = 2025 + semester 1 = Spring 2025; semester 3 = Autumn. */
  assert.match(circulation, /function sessionLabel\(row, stored\)/);
  assert.match(circulation, /d\.academicSession \+ " " \+ d\.admissionYear/);
  assert.match(circulation, /m\[3\] === "1" \? "Spring" : "Autumn"/);
  /* Derived batch no longer embeds the department code. */
  assert.doesNotMatch(circulation, /batch: dept \? dept \+ " " \+ session/);
  assert.match(circulation, /batch: session \+ " " \+ year/);
  /* Stored "CSE Spring 2025" fallback is cleaned to the session only. */
  assert.match(circulation, /\(Spring\|Autumn\|Fall\|Summer\)\\s\+\(\\d\{4\}\)/);
});

test("department cell is department line over session line, once each", () => {
  assert.match(circulation, /const parts = \[dept, sessionLabel\(row\)\]\.filter\(Boolean\);/);
  assert.match(circulation, /parts\.join\("\\n"\)/);
  assert.doesNotMatch(circulation, /row\.batch \|\| d\.batch\]\.filter\(Boolean\)/);
  /* Fines dept/semester line uses the same deduped session. */
  assert.match(circulation, /const semester = sessionLabel\(/);
  assert.match(myLibrary, /idMatch\[2\] === "1" \? "Spring" : "Autumn"/);
});

test("department cell wraps instead of truncating the year", () => {
  assert.match(css, /#desk-loans-body td:nth-child\(3\)[^{]*\{[^}]*white-space: pre-line !important/);
  assert.match(css, /#desk-returned-body td:nth-child\(3\)/);
  assert.match(css, /#desk-tracking-body td:nth-child\(3\)/);
  assert.match(css, /\.fines-table \.fine-dept-sem \{ white-space: normal/);
});

test("combined dept+session columns are labelled Dept / Session", () => {
  /* Active loans, Returned, Tracking: cell is "CSE\nSpring 2025", so the
     header must say both (Rakib 2026-12-18: "DEPT AND SESSION HOBE"). */
  const headers = index.match(/>Dept \/ Session<\/th><th scope="col">Book \/ Accession<\/th>/g) || [];
  assert.equal(headers.length, 3);
  assert.doesNotMatch(index, />Department<\/th><th scope="col">Book \/ Accession<\/th>/);
  /* Member fines cell carries dept + session under the identity column. */
  assert.match(index, /Student ID \/ email \/ dept \/ session<\/th>/);
  /* Department-only columns stay Department (borrow requests has its own
     Batch / Type column; analytics is department only). */
  assert.match(index, />Department<\/th><th scope="col">Batch \/ Type<\/th>/);
  assert.match(index, />Department<\/th><th scope="col">Students<\/th>/);
  /* Dept/session column widened so the label/year never truncates. */
  const cols = index.match(/<col style="width:10%"><col style="width:15%">/g) || [];
  assert.equal(cols.length, 3);
});

test("dept/session cache-bust", () => {
  assert.match(index, /mobile-fix\.css\?v=20261218-advancedsearch/);
  assert.match(index, /main\.js\?v=20261218-deptsession-loginpersist-stalecache-advancedsearch/);
  assert.match(main, /circulation\.js\?v=20261218-deptsession/);
  assert.match(main, /my-library\.js\?v=20261218-deptsession/);
});

/* CI retrigger: combined cache-bust verified locally 18/18 + CI subset 47/47. */
