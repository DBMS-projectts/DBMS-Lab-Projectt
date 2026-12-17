/* Data-add bugs (2026-12-17): report category, book copies/location,
   stale counts after delete, stuck submit, student live search. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = p => readFileSync(new URL(p, import.meta.url), "utf8");

test("problem report category is set explicitly", () => {
  const js = read("../js/student-reports.js");
  assert.match(js, /data\.set\("category", category\)/);
  assert.match(read("../index.html"), /<option value="WEBSITE_BUG">Website bugs<\/option>/);
});

test("add book creates copies with accession and location", () => {
  const html = read("../index.html");
  assert.match(html, /name="copyCount"/);
  assert.match(html, /name="accessionPrefix"/);
  assert.match(html, /name="shelfLocation"/);
  const js = read("../js/book-admin.js");
  assert.match(js, /api\("\/copies"/);
  assert.match(js, /shelfLocation/);
});

test("delete clears card, counts and saved cache", () => {
  const js = read("../js/catalogue.js");
  const fn = js.slice(js.indexOf("async function deleteBook"));
  assert.match(fn, /books = books\.filter/);
  assert.match(fn, /statsCache\.clear\(\)/);
  assert.match(fn, /localStorage\.removeItem/);
});

test("submit refresh is not awaited inside busy", () => {
  assert.match(read("../js/library-requests.js"),
    /refreshMyRequests\(\)\.catch/);
  assert.doesNotMatch(read("../js/library-requests.js"),
    /await refreshMyRequests\(\);\n        if \(autoRejected\)/);
  assert.match(read("../js/student-reports.js"),
    /refreshMyReports\(\)\.catch/);
});

test("student search filters live", () => {
  const js = read("../js/patron/students.js");
  assert.match(js, /elements\.q\?\.addEventListener\("input", queueFilter\)/);
  assert.match(js, /elements\.departmentId\?\.addEventListener\("change", queueFilter\)/);
});
