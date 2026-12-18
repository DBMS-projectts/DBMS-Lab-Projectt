/* Member fines: every fine shows automatically for staff, and the
   search box filters live by student ID / member ID / email / name. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setupDom, waitFor, fillAndSubmitLogin, openSignIn, staffRoutes } from "./harness.mjs";

const FINES = [
  { fine_id: 3, borrowing_id: 13, memberId: 4, memberName: "Shaf Noor Ahammad Shan",
    memberEmail: "c251035@ugrad.iiuc.ac.bd", studentId: "C251035", departmentCode: "CSE", semester: "CSE Spring 2025", title: "LaTeX Guide",
    issueDate: "2026-11-13", dueDate: "2026-11-28", returnDate: "2026-12-06",
    lateDays: 8, finePerDay: "1.00",
    fine_amount: "8.00", total_paid: "0.00", balance_due: "8.00", fine_status: "UNPAID" },
  { fine_id: 2, borrowing_id: 12, memberId: 3, memberName: "Mohammad Alam Nabir",
    memberEmail: "c251010@ugrad.iiuc.ac.bd", studentId: "C251010", departmentCode: "CSE", semester: "CSE Spring 2025", title: "Database Systems",
    issueDate: "2026-10-24", dueDate: "2026-11-08", returnDate: "2026-12-03",
    lateDays: 25, finePerDay: "1.00",
    fine_amount: "25.00", total_paid: "0.00", balance_due: "25.00", fine_status: "UNPAID" },
  { fine_id: 1, borrowing_id: 11, memberId: 1, memberName: "Rakibul Hasan Rakib",
    memberEmail: "c251040@ugrad.iiuc.ac.bd", studentId: "C251040", departmentCode: "CSE", semester: "CSE Spring 2025", title: "Clean Code",
    issueDate: "2026-11-08", dueDate: "2026-11-23", returnDate: "2026-12-05",
    lateDays: 12, finePerDay: "1.00",
    fine_amount: "12.00", total_paid: "0.00", balance_due: "12.00", fine_status: "UNPAID" }
];

test("member fines: all show by default, search filters, Show all restores", async () => {
  const handler = staffRoutes({ "/fines": () => ({ body: FINES }) });
  const { document, window } = setupDom({ handler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("sign-in-button").hidden === false, "start screen");

  openSignIn(document, "admin");
  fillAndSubmitLogin(document, "librarian@iiuc.test", "secret123");
  await waitFor(() => document.getElementById("user-box").hidden === false, "signed-in state");
  window.location.hash = "#/fines";

  const body = document.getElementById("desk-fines-body");
  await waitFor(() => body.querySelectorAll("tr").length === 3, "all fines auto-loaded");
  const text = body.textContent;
  assert.match(text, /Rakibul Hasan Rakib/);
  assert.match(text, /C251040/);
  assert.match(text, /Mohammad Alam Nabir/);
  assert.match(text, /Shaf Noor Ahammad Shan/);
  assert.match(text, /Pay cash/);
  assert.match(text, /Waive/);
  /* Enriched details render: book, student ID/email, BDT money,
     status badge, compact actions — and never "undefined". */
  assert.match(text, /Clean Code/);
  assert.match(text, /Database Systems/);
  assert.match(text, /c251040@ugrad\.iiuc\.ac\.bd/);
  assert.match(text, /CSE \u00b7 Spring 2025/);
  assert.doesNotMatch(text, /CSE \u00b7 CSE/);
  assert.equal(body.querySelectorAll(".fine-dept-sem").length, 3);
  assert.match(text, /12\.00 BDT/);
  assert.match(text, /25\.00 BDT/);
  assert.doesNotMatch(text, /undefined/);
  assert.equal(body.querySelectorAll(".fine-member-name").length, 3);
  assert.equal(body.querySelectorAll(".fine-student-id").length, 3);
  assert.equal(body.querySelectorAll(".fine-book").length, 3);
  assert.equal(body.querySelectorAll(".fine-money").length, 9);
  assert.equal(body.querySelectorAll(".loan-badge.bad").length, 3);
  assert.equal(body.querySelectorAll(".fine-actions-inner").length, 3);
  assert.equal(body.querySelectorAll(".fine-amount-input").length, 3);
  /* Detail line: issued/due/returned dates + late calculation. */
  assert.equal(body.querySelectorAll(".fine-detail").length, 3);
  assert.match(text, /Issued 08 Nov 2026/);
  assert.match(text, /Due 23 Nov 2026/);
  assert.match(text, /Returned 05 Dec 2026/);
  assert.match(text, /12 days late \u00d7 1\.00 BDT\/day = 12\.00 BDT/);
  assert.match(text, /25 days late \u00d7 1\.00 BDT\/day = 25\.00 BDT/);
  assert.match(text, /8 days late \u00d7 1\.00 BDT\/day = 8\.00 BDT/);
  assert.equal(document.getElementById("desk-fine-total").textContent,
    "3 fines · outstanding 45.00 BDT");

  const search = document.getElementById("fine-search");
  const type = value => {
    search.value = value;
    search.dispatchEvent(new window.Event("input", { bubbles: true }));
  };

  type("C251040");
  assert.equal(body.querySelectorAll("tr").length, 1, "uppercase student ID filters");
  assert.match(body.textContent, /Rakibul Hasan Rakib/);

  type("c251040");
  assert.equal(body.querySelectorAll("tr").length, 1, "student ID filters");
  assert.match(body.textContent, /Rakibul Hasan Rakib/);
  assert.equal(document.getElementById("desk-fine-total").textContent,
    "1 of 3 fines · outstanding 12.00 BDT");

  type("251010");
  assert.equal(body.querySelectorAll("tr").length, 1, "ID without prefix filters");
  assert.match(body.textContent, /Mohammad Alam Nabir/);

  type("shan");
  assert.equal(body.querySelectorAll("tr").length, 1, "name filters");

  type("c251035@ugrad.iiuc.ac.bd");
  assert.equal(body.querySelectorAll("tr").length, 1, "email filters");
  assert.match(body.textContent, /Shaf Noor Ahammad Shan/);

  type("1");
  assert.equal(body.querySelectorAll("tr").length, 1, "member ID 1 is exact");
  assert.match(body.textContent, /Rakibul Hasan Rakib/);

  document.getElementById("fine-clear-search").click();
  assert.equal(body.querySelectorAll("tr").length, 3, "Show all restores every fine");
  assert.equal(search.value, "");
});

test("member fines: old-backend rows never show undefined, actions stay compact", () => {
  const circulation = readFileSync(new URL("../js/circulation.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../css/mobile-fix.css", import.meta.url), "utf8");
  const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  /* Missing enriched fields (backend deploy lag) fall back gracefully. */
  assert.match(circulation, /Member details unavailable/);
  assert.doesNotMatch(circulation, /"Member #" \+ fine\.memberId/);
  assert.match(circulation, /fine-actions-inner/);
  /* Compact inline actions override the stacked full-width desk rule. */
  assert.match(css, /\.fines-table \.fine-actions-inner \{[^}]*display: flex/);
  assert.match(css, /\.fines-table td\.fine-actions \.btn \{[^}]*display: inline-flex[^}]*width: auto/);
  assert.match(css, /\.fines-table td\.fine-money/);
  assert.match(index, /desk-table fines-table/);
  assert.match(index, /20261218-deptsession/);
  assert.match(index, /fine-search-form/);
  assert.match(css, /\.fine-search-form \{[^}]*grid-template-columns: minmax\(220px, 1fr\) auto auto/);
});

test("my fines: student panel shows the same fine detail line", () => {
  const myLibrary = readFileSync(new URL("../js/my-library.js", import.meta.url), "utf8");
  const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(myLibrary, /Issued /);
  assert.match(myLibrary, /days late/);
  assert.match(myLibrary, /BDT\/day/);
  assert.match(myLibrary, /fine-detail/);
  assert.match(myLibrary, /department/);
  assert.match(myLibrary, /semester/);
  assert.match(index, /fines-table my-fines-table/);
});
