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
let fineLookupSequence = 0;
let activeFineMemberId = null;

/* Render data rows only. Each view owns its empty state: with no rows the
   table hides and a one-line message shows instead of an empty table. */
function fillRows(bodyId, rows, renderRow) {
  const body = $(bodyId);
  body.replaceChildren();
  rows.forEach(item => body.append(renderRow(item)));
}

function setTableEmpty(bodyId, emptyId, empty, emptyText) {
  $(bodyId).closest(".table-scroll").hidden = empty;
  const line = $(emptyId);
  if (emptyText != null) setText(line, emptyText);
  line.hidden = !empty;
}

async function refreshCirculation() {
  /* #circulation is the router wrapper for the desk views; the router picks
     which child view (desk / fines / reports) is on screen. */
  const section = $("circulation");
  if (!isStaff()) { section.hidden = true; return; }
  section.hidden = false;
  try {
    const rawLoans = await api("/borrowings");
    const loans = rawLoans.map(loan => ({
      id: loan.id ?? loan.borrowingId ?? loan.borrowing_id,
      memberId: loan.memberId ?? loan.member_id,
      memberName: loan.memberName ?? loan.member_name,
      bookId: loan.bookId ?? loan.book_id,
      bookTitle: loan.bookTitle ?? loan.title ?? loan.book_title,
      accessionNumber: loan.accessionNumber ?? loan.accession_number,
      issueDate: loan.issueDate ?? loan.issue_date,
      dueDate: loan.dueDate ?? loan.due_date,
      renewalCount: loan.renewalCount ?? loan.renewal_count ?? 0
    }));
    setTableEmpty("desk-loans-body", "desk-loans-empty", loans.length === 0);
    fillRows("desk-loans-body", loans, loan => {
      const row = textRow([
        loan.memberName || ("Member #" + loan.memberId),
        loan.bookTitle || ("Book #" + loan.bookId), orDash(loan.accessionNumber),
        orDash(loan.issueDate), orDash(loan.dueDate), loan.renewalCount
      ]);
      const cell = document.createElement("td");
      cell.append(
        actionButton("Return", () => deskReturn(loan.id)),
        document.createTextNode(" "),
        actionButton("Renew", () => deskRenew(loan.id)));
      row.append(cell);
      return row;
    });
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
    await api("/borrowings/" + encodeURIComponent(id) + "/return", { method: "POST" });
    showToast("Book returned successfully.");
    await refreshCirculation();
  } catch (error) { setText($("circulation-message"), "Return failed: " + error.message); }
}

async function deskRenew(id) {
  try {
    const result = await api("/borrowings/" + encodeURIComponent(id) + "/renew", { method: "POST" });
    showToast("Renewed. New due date: " + (result.dueDate ?? result.due_date ?? "updated") + ".");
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
    showToast("Issued. Due date: " + (result.dueDate ?? result.due_date ?? "updated") + " (loan #" + (result.id ?? result.borrowingId ?? result.borrowing_id ?? "—") + ").");
    event.currentTarget.reset();
    await refreshCirculation();
  } catch (error) { setText($("circulation-message"), "Issue failed: " + error.message); }
}

async function fineLookup(event) {
  event.preventDefault();
  const memberId = Number(new FormData(event.currentTarget).get("memberId"));
  await loadMemberFines(memberId);
}

async function loadMemberFines(memberId) {
  const sequence = ++fineLookupSequence;
  activeFineMemberId = memberId;
  const body = $("desk-fines-body");
  body.replaceChildren();
  body.closest(".table-scroll").hidden = true;
  setText($("desk-fines-empty"), "Loading fines…");
  $("desk-fines-empty").hidden = false;
  setText($("desk-fine-total"), "");

  try {
    const result = await api("/fines/member/" + encodeURIComponent(memberId));
    if (sequence !== fineLookupSequence || activeFineMemberId !== memberId) return;
    const fines = (result.fines || []).map(fine => ({
      id: fine.fine_id ?? fine.id,
      borrowingId: fine.borrowing_id ?? fine.borrowingId,
      amount: fine.fine_amount ?? fine.amount,
      paidAmount: fine.total_paid ?? fine.paidAmount ?? 0,
      balanceDue: fine.balance_due ?? fine.balanceDue ?? 0,
      status: fine.fine_status ?? fine.status
    }));
    setText($("desk-fine-total"), "Unpaid total: " + (result.totalOutstanding ?? result.unpaidTotal ?? 0) + " BDT");
    setTableEmpty("desk-fines-body", "desk-fines-empty", fines.length === 0, "No fines for this member.");
    fillRows("desk-fines-body", fines, fine => {
      const row = textRow([fine.id, fine.borrowingId, fine.amount, fine.paidAmount, fine.status]);
      const cell = document.createElement("td");
      if (fine.status !== "PAID" && fine.status !== "WAIVED" && Number(fine.balanceDue) > 0) {
        cell.append(
          actionButton("Pay cash", () => payFine(fine.id, fine.balanceDue)),
          document.createTextNode(" "),
          actionButton("Waive", () => waiveFine(fine.id, fine.balanceDue)));
      }
      row.append(cell);
      return row;
    });
  } catch (error) {
    if (sequence !== fineLookupSequence) return;
    body.replaceChildren();
    body.closest(".table-scroll").hidden = true;
    setText($("desk-fine-total"), "");
    setText($("desk-fines-empty"), "Could not load fines. Please try the lookup again.");
    $("desk-fines-empty").hidden = false;
    setText($("circulation-message"), "Fine lookup failed: " + error.message);
  }
}

async function refreshCurrentFineLookup() {
  if (activeFineMemberId != null) await loadMemberFines(activeFineMemberId);
}

async function payFine(fineId, balanceDue) {
  try {
    await api("/fines/" + encodeURIComponent(fineId) + "/payments", {
      method: "POST", body: JSON.stringify({ amount: Number(balanceDue), method: "CASH" })
    });
    showToast("Payment recorded.");
    await refreshCurrentFineLookup();
  } catch (error) { setText($("circulation-message"), "Payment failed: " + error.message); }
}

async function waiveFine(fineId, balanceDue) {
  const reason = window.prompt("Reason for waiving this fine (required):");
  if (!reason || !reason.trim()) {
    setText($("circulation-message"), "Waiver cancelled: a reason is required.");
    return;
  }
  try {
    const result = await api("/fines/" + encodeURIComponent(fineId) + "/waive", {
      method: "POST", body: JSON.stringify({ amount: Number(balanceDue), reason: reason.trim() })
    });
    showToast("Fine waiver recorded. Status: " + (result.fineStatus || "updated") + ".");
    await refreshCurrentFineLookup();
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
    const rows = report.rows || [];
    setTableEmpty("report-body", "report-empty", rows.length === 0, "No rows in this report.");
    fillRows("report-body", rows,
      row => textRow(columns.map(column => orDash(row[column]))));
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
  /* Desk fines and reports start un-queried: show the prompt line only,
     not an empty table. The first lookup/view swaps them. */
  $("desk-fines-body").closest(".table-scroll").hidden = true;
  $("report-body").closest(".table-scroll").hidden = true;
  $("issue-form").addEventListener("submit", deskIssue);
  $("fine-lookup-form").addEventListener("submit", fineLookup);
  $("report-view").addEventListener("click", viewReport);
  $("report-download").addEventListener("click", downloadReport);
}

export { refreshCirculation };
