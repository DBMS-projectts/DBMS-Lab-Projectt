import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../css/library-requests.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

// Long attachment filename spilled over the Submitted time column
// (2026-12-17 screenshot): attachment column was 9% while the chip
// allowed 220px and the cell had min-width 150px.
test("attachment column wide enough and chip truncates inside it", () => {
  assert.match(css, /td:nth-child\(5\) \{ width: 14%; \}/);
  assert.match(css, /td\.report-attachment \{\s*min-width: 0; overflow: hidden;/);
  assert.match(css, /\.attachment-chip \{\s*display: block; max-width: 100%;[^}]*text-overflow: ellipsis; white-space: nowrap;/);
  assert.match(css, /td\.report-submitted \{\s*white-space: nowrap; overflow: hidden;/);
});

test("column widths still total 100%", () => {
  const widths = [...css.matchAll(/#view-student-reports \.reports-table td:nth-child\(\d\) \{ width: (\d+)%; \}/g)]
    .map(m => Number(m[1]));
  assert.equal(widths.length, 8);
  assert.equal(widths.reduce((a, b) => a + b, 0), 100);
});

test("stylesheet cache-busted for the attachment fix", () => {
  assert.match(html, /library-requests\.css\?v=20261217-attachment/);
});
