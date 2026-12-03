/* Circulation desk (staff only): issue and return at the desk, member fine
   lookup with payment and waivers, and the built-in reports. Every action is
   authorized by the backend; this page only renders what staff may do. */
import { api, apiBlob } from "./api.js";
import { isStaff, state } from "./state.js";
import { $, actionButton, downloadBlob, el, orDash, setText, showToast, textRow } from "./ui.js";

const REPORT_LABELS = {
  "available-books": "Available books", "borrowed-books": "Borrowed books",
  "overdue-books": "Overdue books", "members": "Members",
  "fine-collection": "Fine collection", "top-borrowed": "Most borrowed books"
};
let reportTypes = [];

function fillTable(bodyId, rows, renderRow, emptyText) {
  const body = $(bodyId);
  body.replaceChildren();
  if (!rows.length) {
    const row = el("tr");
    const cell = el("td", null, emptyText);
    cell.colSpan = 7;
    row.append(cell);
    body.append(row);
    return;
  }
  rows.forEach(item => body.append(renderRow(item)));
}

async function refreshCirculation() {
  /* #circulation is the router wrapper for the desk views; the router picks
     which child view (desk / fines / reports) is on screen. */
  const section = $("circulation");
  if (!isStaff()) { section.hidden = true; return; }
  section.hidden = false;
  try {
    const loans = await api("/borrowings/active");
    fillTable("desk-loans-body", loans, loan => {
      const row = textRow([
        loan.memberName || ("Member #" + loan.memberId),
        loan.bookTitle || ("Book #" + loan.bookId), orDash(loan.accessionNumber),
        orDash(loan.issueDate), orDash(loan.dueDate), loan.renewalCount ?? 0
      ]);
      const cell = document.createElement("td");
      cell.append(
        actionButton("Return", () => deskReturn(loan.id)),
        document.createTextNode(" "),
        actionButton("Renew", () => deskRenew(loan.id)));
      row.append(cell);
      return row;
    }, "No active loans.");
  } catch (error) {
    setText($("circulation-message"), "Could not load active loans: " + error.message);
  }
  try {
    const result = await api("/reports/types");
    reportTypes = result.types || [];
    const select = $("report-type");
    select.replaceChildren();
    reportTypes.forEach(type => select.add(new Option(REPORT_LABELS[type] || type, type)));
  } catch (_) { /* the reports viewer stays empty; the message above covers outages */ }
}

async function deskReturn(id) {
  try {
    const result = await api("/borrowings/" + id + "/return", { method: "POST" });
    showToast(result.fineAmount > 0
      ? "Returned. Late fine created: " + result.fineAmount + " BDT (fine #" + result.fineId + ")."
      : "Returned with no fine.");
    await refreshCirculation();
  } catch (error) { setText($("circulation-message"), "Return failed: " + error.message); }
}

async function deskRenew(id) {
  try {
    const result = await api("/borrowings/" + id + "/renew", { method: "POST" });
    showToast("Renewed. New due date: " + result.dueDate + ".");
    await refreshCirculation();
  } catch (error) { setText($("circulation-message"), "Renew failed: " + error.message); }
}

async function deskIssue(event) {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  try {
    const copy = await api("/copies/by-accession/" + encodeURIComponent(String(data.get("accession")).trim()));
    const result = await api("/borrowings/issue", {
      method: "POST",
      body: JSON.stringify({ memberId: Number(data.get("memberId")), copyId: copy.id })
    });
    showToast("Issued. Due date: " + result.dueDate + " (loan #" + result.id + ").");
    event.currentTarget.reset();
    await refreshCirculation();
  } catch (error) { setText($("circulation-message"), "Issue failed: " + error.message); }
}

async function fineLookup(event) {
  event.preventDefault();
  const memberId = Number(new FormData(event.currentTarget).get("memberId"));
  try {
    const result = await api("/fines/member/" + memberId);
    setText($("desk-fine-total"), "Unpaid total: " + result.unpaidTotal + " BDT");
    fillTable("desk-fines-body", result.fines || [], fine => {
      const row = textRow([fine.id, fine.borrowingId, fine.amount, orDash(fine.paidAmount), fine.status]);
      const cell = document.createElement("td");
      if (fine.status !== "PAID" && fine.status !== "WAIVED") {
        cell.append(
          actionButton("Pay cash", () => payFine(fine.id)),
          document.createTextNode(" "),
          actionButton("Waive", () => waiveFine(fine.id)));
      }
      row.append(cell);
      return row;
    }, "No fines for this member.");
  } catch (error) { setText($("circulation-message"), "Fine lookup failed: " + error.message); }
}

async function payFine(fineId) {
  try {
    const result = await api("/fines/" + fineId + "/pay", {
      method: "POST", body: JSON.stringify({ paymentMethod: "CASH" })
    });
    showToast("Payment recorded. Fine status: " + result.status + ".");
  } catch (error) { setText($("circulation-message"), "Payment failed: " + error.message); }
}

async function waiveFine(fineId) {
  const reason = window.prompt("Reason for waiving this fine (required):");
  if (!reason || !reason.trim()) {
    setText($("circulation-message"), "Waiver cancelled: a reason is required.");
    return;
  }
  try {
    const result = await api("/fines/" + fineId + "/waive", {
      method: "POST", body: JSON.stringify({ reason: reason.trim() })
    });
    showToast("Fine waived. Status: " + result.status + ".");
  } catch (error) { setText($("circulation-message"), "Waiver failed: " + error.message); }
}

async function viewReport() {
  const type = $("report-type").value;
  if (!type) return;
  try {
    const report = await api("/reports/" + type);
    const columns = report.columns || [];
    const head = $("report-head");
    head.replaceChildren();
    const headRow = document.createElement("tr");
    columns.forEach(column => headRow.append(el("th", null, column)));
    head.append(headRow);
    fillTable("report-body", report.rows || [],
      row => textRow(columns.map(column => orDash(row[column]))), "No rows.");
  } catch (error) { setText($("circulation-message"), "Report failed: " + error.message); }
}

async function downloadReport() {
  const type = $("report-type").value;
  if (!type) return;
  try {
    downloadBlob(await apiBlob("/reports/" + type + "/export"), type + ".csv");
  } catch (error) { setText($("circulation-message"), "Download failed: " + error.message); }
}

export function initCirculation() {
  $("issue-form").addEventListener("submit", deskIssue);
  $("fine-lookup-form").addEventListener("submit", fineLookup);
  $("report-view").addEventListener("click", viewReport);
  $("report-download").addEventListener("click", downloadReport);
}

export { refreshCirculation };
