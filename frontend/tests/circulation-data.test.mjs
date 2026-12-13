import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const js = readFileSync(new URL("../js/circulation.js", import.meta.url), "utf8");

test("circulation tables show evaluation data columns", () => {
  for (const h of ["Student ID", "Department", "Batch / Type", "Contact", "Book / Copies", "Requested / Decided (Dhaka)",
    "Loan / Renewals", "Days left / overdue", "Renewals"])
    assert.ok(html.includes(h), h);
  assert.ok(!html.includes("Student ID / Dept"), "ID and department are separate columns");
  assert.match(js, /orDash\(studentField\(loan, "studentId"\)\), deptCell\(loan\)/);
  for (const id of ["desk-requests-summary", "desk-tracking-summary",
    "desk-loans-summary", "desk-returned-summary"])
    assert.ok(html.includes(id), id);
});
test("timestamps formatted in Asia/Dhaka, not raw ISO", () => {
  assert.match(js, /timeZone: "Asia\/Dhaka"/);
  assert.match(js, /fmtDateTime\(request\.requestedAt\)/);
  assert.doesNotMatch(js, /orDash\(request\.requestedAt\)/);
});
test("rows use real backend fields, no invented data", () => {
  for (const f of ["departmentCode", "memberType", "academicSession", "admissionYear",
    "studentEmail", "memberPhone", "availableCopies",
    "copyStatus", "loanDays", "overdueDays", "renewalCount", "decidedByName"])
    assert.ok(js.includes(f), f);
});

test("compact profile dropdown + notification bell", () => {
  const auth = readFileSync(new URL("../js/auth.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../css/mobile-fix.css", import.meta.url), "utf8");
  for (const id of ["notify-button", "notify-badge", "notify-panel", "user-menu-initials"])
    assert.ok(html.includes(id), id);
  assert.match(css, /\.user-menu \{ width: min\(280px/);
  assert.match(css, /\.user-menu-logout \{ color: var\(--danger/);
  assert.doesNotMatch(html, /class="btn user-menu-logout"/);
  for (const path of ["/borrow-requests", "/reports/student", "/borrowings/my", "/fines/my"])
    assert.ok(auth.includes(path), path);
});

test("student details derived from IIUC email prefix fallback", () => {
  assert.match(js, /derivedStudent/);
  assert.match(js, /studentField\(request, "studentId"\)/);
  assert.match(js, /\["C","CSE"\]/);
  const css = readFileSync(new URL("../css/mobile-fix.css", import.meta.url), "utf8");
  assert.match(css, /\.desk-card \{ width: 100%; max-width: 100%; margin-inline: 0/);
  assert.match(css, /#desk-requests-body td:last-child \.btn \{ display: block; width: 100%/);
});

test("borrow requests 9 columns, colgroup, no header overlap", () => {
  assert.match(html, /requests-table/);
  assert.equal((html.match(/<col style=/g) || []).length >= 9, true);
  assert.ok(!html.includes("<th scope=\"col\">Copies available</th>"));
  const css = readFileSync(new URL("../css/mobile-fix.css", import.meta.url), "utf8");
  assert.match(css, /\.requests-table th \{ white-space: normal/);
  assert.match(css, /#desk-requests-body td:last-child \.btn \{ white-space: normal/);
});
test("borrow cells wrap inside column; refresh keeps hash route", () => {
  const css = readFileSync(new URL("../css/mobile-fix.css", import.meta.url), "utf8");
  assert.match(css, /\.requests-table th, \.requests-table td \{[^}]*overflow-wrap: anywhere !important/);
  assert.match(css, /\.requests-table th, \.requests-table td \{[^}]*min-width: 0 !important/);
  const router = readFileSync(new URL("../js/router.js", import.meta.url), "utf8");
  assert.match(router, /hasToken\(\)\) return \[\.\.\.STAFF_ROUTES, \.\.\.MEMBER_ROUTES\]/);
});
test("all circulation tables 9 columns, colgroup, no overlap", () => {
  assert.equal((html.match(/circ-table/g) || []).length, 3);
  for (const h of ["Book / Accession", "Issued / Due / Returned", "Loan / Renewals", "Member / Type", "Issued / Due"])
    assert.ok(html.includes(h), h);
  for (const bad of ["<th scope=\"col\">Renewals</th><th scope=\"col\">Status</th>"])
    assert.ok(!html.includes(bad), bad);
  const css = readFileSync(new URL("../css/mobile-fix.css", import.meta.url), "utf8");
  assert.match(css, /\.circ-table th, \.circ-table td \{[^}]*overflow-wrap: anywhere !important/);
  assert.match(css, /\.circ-table td:last-child \.btn \{[^}]*white-space: normal/);
  assert.match(js, /row\.children\[7\]/);
});

test("approve fills top issue form, no dialog, approve after issue", () => {
  assert.ok(!html.includes("approve-dialog"));
  assert.match(js, /form\.elements\.memberLookup\.value = studentId/);
  assert.match(js, /form\.elements\.bookLookup\.value = isbn/);
  assert.match(js, /scrollIntoView/);
  assert.match(js, /issuedForRequest\.set/);
  assert.match(js, /Now click Approve/);
});

test("approve after issue verifies book ISBN, not next available accession", () => {
  assert.match(js, /alreadyIssued \? \(request\.isbn/);
  assert.match(js, /ISSUED — click Approve/);
  assert.match(js, /alreadyIssued \? "Already issued/);
});
