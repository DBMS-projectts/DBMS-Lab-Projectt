/* My loans redesign: summary stats, status badges, Active/History tabs.
   Dates are generated relative to today so the badge text is deterministic. */
import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, makeBooks, fillAndSubmitLogin, openSignIn } from "./harness.mjs";

const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};

test("loans page: stats, badges, renewal counts and history tab use real API data", async () => {
  const me = { fullName: "Mina Member", email: "mina@ugrad.iiuc.ac.bd", role: "STUDENT", memberId: 5, memberType: "STUDENT" };
  const handler = (path) => {
    if (path === "/auth/me") return { body: me };
    if (path.startsWith("/books")) return { body: makeBooks(2) };
    if (path === "/borrowings/my") return { body: [
      { bookTitle: "Database System Concepts", accessionNumber: "ACC-0001", issueDate: day(-5), dueDate: day(10), status: "ACTIVE", renewalCount: 1 },
      { bookTitle: "Clean Architecture", accessionNumber: "ACC-0002", issueDate: day(-13), dueDate: day(2), status: "ACTIVE", renewalCount: 0 },
      { bookTitle: "Operating System Concepts", accessionNumber: "ACC-0003", issueDate: day(-18), dueDate: day(-3), status: "ACTIVE", renewalCount: 2 }
    ] };
    if (path === "/fines/my") return { body: [{ fine_id: 1, title: "Clean Code", fine_amount: 40, total_paid: 0, balance_due: 40, fine_status: "UNPAID" }] };
    if (path === "/reservations/my") return { body: [] };
    if (path === "/members/my-history") return { body: [
      { borrowing_id: 9, title: "Clean Code", accession_number: "ACC-0009", issue_date: day(-60), due_date: day(-45), return_date: day(-47), renewal_count: 0, borrowing_status: "RETURNED" },
      { borrowing_id: 10, title: "Database System Concepts", accession_number: "ACC-0001", issue_date: day(-5), due_date: day(10), return_date: null, renewal_count: 1, borrowing_status: "ACTIVE" }
    ] };
    if (path.startsWith("/public/books")) return { body: makeBooks(2) };
    return { status: 404, body: { detail: "No route " + path } };
  };
  const { document, window } = setupDom({ handler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("result-count").textContent === "2 books", "guest catalogue loaded");
  openSignIn(document, "student");
  fillAndSubmitLogin(document, "mina@ugrad.iiuc.ac.bd", "secret123");

  await waitFor(() => window.location.hash === "#/loans", "member default route");
  await waitFor(() => document.getElementById("my-loans-body").children.length === 3, "three loan rows render");

  /* Summary stats come from the loan list and the fines endpoint. */
  assert.equal(document.getElementById("loans-stat-active").textContent, "3");
  assert.equal(document.getElementById("loans-stat-active-label").textContent, "Active loans (max 4)");
  assert.equal(document.getElementById("loans-stat-soon").textContent, "1");
  assert.equal(document.getElementById("loans-stat-overdue").textContent, "1");
  assert.equal(document.getElementById("loans-stat-fines").textContent, "40 BDT");
  assert.equal(document.getElementById("loans-limit-books").textContent, "4 books at a time");
  assert.equal(document.getElementById("loans-limit-days").textContent, "15 days per loan");

  /* Badges are computed from due dates; renewals read "X of 2". */
  const rows = [...document.getElementById("my-loans-body").children];
  assert.match(rows[0].textContent, /On time/);
  assert.match(rows[0].textContent, /1 of 2/);
  assert.match(rows[1].textContent, /Due in 2 days/);
  assert.match(rows[2].textContent, /Overdue by 3 days/);
  assert.match(rows[2].textContent, /2 of 2/);

  /* History tab: only returned loans, with a Returned badge. */
  document.getElementById("loans-tab-history").click();
  assert.equal(document.getElementById("loans-panel-active").hidden, true, "active panel hides");
  assert.equal(document.getElementById("loans-panel-history").hidden, false, "history panel shows");
  await waitFor(() => document.getElementById("my-history-body").children.length === 1, "one returned loan in history");
  const historyRow = document.getElementById("my-history-body").children[0];
  assert.match(historyRow.textContent, /Clean Code/);
  assert.match(historyRow.textContent, /Returned/);
  assert.equal(document.getElementById("history-empty").hidden, true, "history empty card hides when data exists");

  document.getElementById("loans-tab-active").click();
  assert.equal(document.getElementById("loans-panel-active").hidden, false, "active panel shows again");
  assert.equal(document.getElementById("loans-panel-history").hidden, true, "history panel hides again");
});
