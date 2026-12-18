/* Member self-service: my loans, my fines, my reservations. The backend
   resolves the member from the login, so this page never sends a member id.
   Visible only when the signed-in account is linked to a member record. */
import { api } from "./api.js?v=20261218-refreshswr";
import { on } from "./events.js";
import { state } from "./state.js";
import { $, actionButton, el, orDash, setText, showToast, textRow } from "./ui.js";

const REJECTION_LABELS = {
  BOOK_UNAVAILABLE: "Book unavailable",
  BORROWING_LIMIT_REACHED: "Borrowing limit reached",
  OVERDUE_BOOK: "Overdue book",
  UNPAID_FINE: "Unpaid fine",
  INCOMPLETE_INFORMATION: "Incomplete information",
  DUPLICATE_REQUEST: "Duplicate request",
  MEMBERSHIP_NOT_ACTIVE: "Membership not active",
  OTHER: "Other"
};


/* Borrowing rules per member type (librarian-confirmed). Used only for the
   summary label and the borrowing-limits card; the backend enforces them. */
const MAX_BOOKS = { STUDENT: 4, TEACHER: 1, GENERAL: 2, ADMIN_STAFF: 4 };
const LOAN_PERIOD = { STUDENT: "15 days", TEACHER: "6 months", GENERAL: "14 days", ADMIN_STAFF: "30 days" };
const MAX_RENEWALS = 2;

/* One empty state per view: with no rows the table hides and only the
   view's empty-state card shows; with rows the card hides and the table
   shows. (Previously an empty table row rendered under the card as well.) */
function fillMemberTable(bodyId, emptyId, rows, renderRow) {
  const body = $(bodyId);
  body.replaceChildren();
  const empty = rows.length === 0;
  body.closest(".table-scroll").hidden = empty;
  $(emptyId).hidden = !empty;
  if (empty) return;
  rows.forEach(item => body.append(renderRow(item)));
}

/* Dates arrive as ISO strings ("2026-01-15" or a timestamp). Parse the date
   part as a local calendar day so day differences never drift by timezone. */
function parseDay(value) {
  if (!value) return null;
  const day = new Date(String(value).slice(0, 10) + "T00:00:00");
  return Number.isNaN(day.getTime()) ? null : day;
}

function formatDay(value) {
  const day = parseDay(value);
  if (!day) return orDash(value);
  return day.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function daysUntil(value) {
  const day = parseDay(value);
  if (!day) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((day - today) / 86400000);
}

/* Status pill for one loan, derived from its dates: a returned loan is
   "Returned"; an active one is overdue / due soon / on time by due date. */
function loanBadge(loan) {
  if (loan.returnDate) return ["loan-badge ok", "Returned"];
  const days = daysUntil(loan.dueDate);
  if (days === null) return ["loan-badge ok", "On loan"];
  if (days < 0) return ["loan-badge bad", "Overdue by " + (-days) + (days === -1 ? " day" : " days")];
  if (days === 0) return ["loan-badge warn", "Due today"];
  if (days <= 3) return ["loan-badge warn", "Due in " + days + (days === 1 ? " day" : " days")];
  return ["loan-badge ok", "On time"];
}

function loanRow(loan, dateField) {
  const row = document.createElement("tr");
  row.append(el("td", null, loan.bookTitle || ("Book #" + loan.bookId)));
  row.append(el("td", null, orDash(loan.accessionNumber)));
  row.append(el("td", null, formatDay(loan.issueDate)));
  row.append(el("td", null, formatDay(loan[dateField])));
  if (!loan.returnDate) {
    const left = daysUntil(loan.dueDate);
    row.append(el("td", null, left === null ? "—"
      : left < 0 ? "Expired " + (-left) + (left === -1 ? " day" : " days") + " ago"
      : left === 0 ? "Expires today (deadline)"
      : left + (left === 1 ? " day" : " days") + " left"));
  }
  const [badgeClass, badgeText] = loanBadge(loan);
  const statusCell = document.createElement("td");
  statusCell.append(el("span", badgeClass, badgeText));
  row.append(statusCell);
  const used = loan.renewalCount ?? 0;
  row.append(el("td", null, used + " of " + MAX_RENEWALS +
    " (" + Math.max(MAX_RENEWALS - used, 0) + " left)"));
  if (!loan.returnDate) {
    /* Accruing fine grows automatically each overdue day; the final fine
       is assessed when the book is returned. */
    row.append(el("td", null, Number(loan.accruingFine) > 0
      ? loan.accruingFine + " BDT so far (finalized on return)"
      : "0 BDT"));
    const actionCell = document.createElement("td");
    const days = daysUntil(loan.dueDate);
    if (used >= MAX_RENEWALS) actionCell.append(el("span", null, "No renewals left"));
    else if (days !== null && days < 0) actionCell.append(el("span", null, "Overdue — return first"));
    else actionCell.append(actionButton(
      "Renew (" + (MAX_RENEWALS - used) + " left)", () => renewMyLoan(loan.id)));
    row.append(actionCell);
  }
  return row;
}

/* /members/my-history answers with JDBC column names; normalise them to the
   borrowing shape used by /borrowings/my. */
function normaliseHistoryRow(row) {
  return {
    bookTitle: row.title ?? row.bookTitle,
    bookId: row.book_id ?? row.bookId,
    accessionNumber: row.accession_number ?? row.accessionNumber,
    issueDate: row.issue_date ?? row.issueDate,
    dueDate: row.due_date ?? row.dueDate,
    returnDate: row.return_date ?? row.returnDate,
    renewalCount: row.renewal_count ?? row.renewalCount ?? 0
  };
}

/* /fines/my answers with a bare array of JDBC rows (fine_id, title,
   fine_amount, total_paid, balance_due, fine_status) - there is no
   unpaidTotal wrapper and no created-at column. Normalise to the shape
   this page renders; the unpaid total is the outstanding balance of
   UNPAID / PARTIALLY_PAID fines, matching FineService.finesForMember. */
function normaliseFines(payload) {
  const rows = Array.isArray(payload) ? payload : (payload?.fines || []);
  const fines = rows.map(fine => ({
    fineId: fine.fine_id ?? fine.fineId ?? fine.id,
    title: fine.title,
    amount: fine.fine_amount ?? fine.amount,
    paidAmount: fine.total_paid ?? fine.paidAmount,
    balanceDue: fine.balance_due ?? fine.balanceDue,
    status: fine.fine_status ?? fine.status,
    issueDate: fine.issueDate ?? fine.issue_date,
    dueDate: fine.dueDate ?? fine.due_date,
    returnDate: fine.returnDate ?? fine.return_date,
    lateDays: fine.lateDays ?? fine.late_days,
    finePerDay: fine.finePerDay ?? fine.fine_per_day,
    department: fine.departmentCode ?? fine.department_code ??
      fine.departmentName ?? fine.department_name,
    semester: fine.semester ?? fine.batch,
    studentId: fine.studentId ?? fine.student_id
  }));
  const unpaidTotal = fines
    .filter(fine => fine.status === "UNPAID" || fine.status === "PARTIALLY_PAID")
    .reduce((sum, fine) => sum + (Number(fine.balanceDue) || 0), 0);
  return { unpaidTotal, fines };
}

function fineMoney(value) {
  const amount = Number(value);
  return value == null || !Number.isFinite(amount)
    ? "\u2014" : amount.toFixed(2) + " BDT";
}

/* "Issued 08 Nov 2026 · Due 23 Nov 2026 · Returned 05 Dec 2026 ·
   12 days late × 1.00 BDT/day = 12.00 BDT" for the member's own fine. */
function fineDetailLine(fine) {
  if (!fine.issueDate && !fine.dueDate && fine.lateDays == null &&
      !fine.department && !fine.semester) return null;
  const parts = [];
  /* Department once, session once: stored semester may repeat the
     department ("CSE Spring 2025") or carry a wrong session, so derive
     from the student ID when it parses (C251035 = Spring 2025). */
  const idMatch = String(fine.studentId || "").toUpperCase()
    .match(/^[A-Z]{1,3}(\d{2})([13])\d{3}$/);
  const stored = String(fine.semester || "").trim();
  const storedMatch = stored.match(/(Spring|Autumn|Fall|Summer)\s+(\d{4})/i);
  const session = idMatch
    ? (idMatch[2] === "1" ? "Spring" : "Autumn") + " " + (2000 + Number(idMatch[1]))
    : storedMatch
      ? storedMatch[1][0].toUpperCase() + storedMatch[1].slice(1).toLowerCase() + " " + storedMatch[2]
      : (fine.department && stored.toUpperCase().startsWith(String(fine.department).toUpperCase())
        ? stored.slice(String(fine.department).length).replace(/^[\s·\-–]+/, "").trim()
        : stored) || null;
  const deptSem = [fine.department,
    session && session.toUpperCase() !== String(fine.department || "").toUpperCase() ? session : null
  ].filter(Boolean).join(" \u00b7 ");
  if (deptSem) parts.push(deptSem);
  if (fine.issueDate) parts.push("Issued " + formatDay(fine.issueDate));
  if (fine.dueDate) parts.push("Due " + formatDay(fine.dueDate));
  parts.push(fine.returnDate
    ? "Returned " + formatDay(fine.returnDate) : "Not returned yet");
  if (fine.lateDays != null) {
    let calc = fine.lateDays +
      (Number(fine.lateDays) === 1 ? " day late" : " days late");
    if (fine.finePerDay != null && Number.isFinite(Number(fine.finePerDay))) {
      calc += " \u00d7 " + Number(fine.finePerDay).toFixed(2) + " BDT/day" +
        " = " + fineMoney(fine.amount);
    }
    parts.push(calc);
  }
  return parts.join(" \u00b7 ");
}

/* /reservations/my likewise answers with JDBC column names
   (reservation_id, book_id, title, reservation_date, reservation_status). */
function normaliseReservation(row) {
  return {
    id: row.reservation_id ?? row.id,
    bookId: row.book_id ?? row.bookId,
    bookTitle: row.title ?? row.bookTitle,
    reservationDate: row.reservation_date ?? row.reservationDate,
    status: row.reservation_status ?? row.status
  };
}

function fillLoanSummary(loans, fines) {
  const soon = loans.filter(loan => { const d = daysUntil(loan.dueDate); return d !== null && d >= 0 && d <= 3; }).length;
  const overdue = loans.filter(loan => { const d = daysUntil(loan.dueDate); return d !== null && d < 0; }).length;
  setText($("loans-stat-active"), String(loans.length));
  setText($("loans-stat-soon"), String(soon));
  setText($("loans-stat-overdue"), String(overdue));
  const accruing = loans.reduce((sum, loan) => sum + (Number(loan.accruingFine) || 0), 0);
  setText($("loans-stat-fines"), (fines.unpaidTotal ?? 0) + " BDT" +
    (accruing > 0 ? " + " + accruing + " BDT accruing" : ""));
  const type = String(state.me?.memberType ?? "").toUpperCase();
  if (MAX_BOOKS[type]) {
    setText($("loans-stat-active-label"), "Books borrowed (max " + MAX_BOOKS[type] + ")");
    setText($("loans-limit-books"), MAX_BOOKS[type] + (MAX_BOOKS[type] === 1 ? " book" : " books") + " at a time");
    setText($("loans-limit-days"), LOAN_PERIOD[type] + " per loan");
  }
}

function selectLoanTab(which) {
  const active = which === "active";
  $("loans-tab-active").setAttribute("aria-selected", String(active));
  $("loans-tab-history").setAttribute("aria-selected", String(!active));
  $("loans-panel-active").hidden = !active;
  $("loans-panel-history").hidden = active;
}

let myLibrarySeq = 0;
const cancelledBorrowIds = new Set();
const cancelledReservationIds = new Set();

async function refreshMyLibrary() {
  const seq = ++myLibrarySeq;
  /* #my-library is the router wrapper for the member views; the router picks
     which child view (loans / reservations / fines) is on screen. */
  const section = $("my-library");
  if (!state.me?.memberId) { section.hidden = true; return; }
  section.hidden = false;
  let history = null;
  try {
    let requestError = null;
    const historyP = api("/members/my-history").catch(() => null);
    const [loans, finesPayload, reservationRows, requestRows, historyRows] =
      await Promise.all([
      api("/borrowings/my"), api("/fines/my"), api("/reservations/my"),
      api("/borrow-requests/my").catch(error => { requestError = error; return []; }),
      historyP
    ]);
    history = historyRows;
    if (requestError) {
      setText($("my-library-message"),
        "Borrow requests could not be loaded: " + requestError.message);
    }
    if (seq !== myLibrarySeq) return; // a newer refresh/cancel superseded this one
    const fines = normaliseFines(finesPayload);
    const reservations = (reservationRows || []).map(normaliseReservation);
    setText($("my-fine-total"), "Unpaid fines: " + fines.unpaidTotal + " BDT");
    fillLoanSummary(loans, fines);
    fillMemberTable("my-loans-body", "loans-empty", loans, loan => loanRow(loan, "dueDate"));
    fillMemberTable("my-fines-body", "fines-empty", fines.fines, fine => {
      const row = document.createElement("tr");
      const bookCell = el("td", "fine-book");
      bookCell.append(el("strong", "fine-book-title",
        fine.title || ("Fine #" + fine.fineId)));
      const detail = fineDetailLine(fine);
      if (detail) bookCell.append(el("small", "fine-sub fine-detail", detail));
      row.append(bookCell,
        el("td", "fine-money", fineMoney(fine.amount)),
        el("td", "fine-money", fineMoney(fine.paidAmount)));
      const statusCell = el("td", "fine-status");
      statusCell.append(el("span",
        "loan-badge " + (fine.status === "PAID" || fine.status === "WAIVED" ? "ok"
          : fine.status === "PARTIALLY_PAID" ? "warn" : "bad"),
        fine.status || "\u2014"));
      row.append(statusCell, el("td", "fine-money", fineMoney(fine.balanceDue)));
      return row;
    });
    fillMemberTable("my-requests-body", "requests-empty", (requestRows || []).map(request =>
      cancelledBorrowIds.has(request.id) ? { ...request, status: "CANCELLED" } : request), request => {
      const rejected = request.status === "REJECTED"
        ? "REJECTED" + (request.rejectionReason
            ? " · " + (REJECTION_LABELS[request.rejectionReason] || request.rejectionReason) : "") +
          (request.rejectedAt || request.decidedAt
            ? " · " + formatDay(request.rejectedAt || request.decidedAt) : "") +
          (request.rejectionMessage ? " — " + request.rejectionMessage : "")
        : request.status;
      const row = textRow([request.bookTitle || ("Book #" + request.bookId),
        formatDay(request.requestedAt), rejected]);
      const cell = document.createElement("td");
      if (request.status === "PENDING") {
        const cancel = actionButton("Cancel", () => cancelBorrowRequest(request.id, cancel));
        cell.append(cancel);
      }
      row.append(cell); return row;
    });
    fillMemberTable("my-reservations-body", "reservations-empty", reservations.map(reservation =>
      cancelledReservationIds.has(reservation.id) ? { ...reservation, status: "CANCELLED" } : reservation), reservation => {
      const row = textRow([
        reservation.bookTitle || ("Book #" + reservation.bookId),
        formatDay(reservation.reservationDate), reservation.status
      ]);
      const cell = document.createElement("td");
      if (reservation.status === "PENDING") {
        const cancel = actionButton("Cancel", () => cancelReservation(reservation.id, cancel));
        cell.append(cancel);
      }
      row.append(cell);
      return row;
    });
  } catch (error) {
    setText($("my-library-message"), "Could not load your library data: " + error.message);
  }
  /* Loan history is a separate, older endpoint; if it is unavailable the
     history tab simply shows its empty state instead of failing the page. */
  try {
    const returned = (history || []).map(normaliseHistoryRow).filter(loan => loan.returnDate);
    fillMemberTable("my-history-body", "history-empty", returned, loan => loanRow(loan, "returnDate"));
  } catch (_) {
    fillMemberTable("my-history-body", "history-empty", [], loan => loanRow(loan, "returnDate"));
  }
}

async function renewMyLoan(id) {
  try {
    await api("/borrowings/my/" + id + "/renew", { method: "POST" });
    showToast("Book renewed. New deadline is in My Books.");
    await refreshMyLibrary();
  } catch (error) { setText($("my-library-message"), "Renew failed: " + error.message); }
}

/* Update the row in place as soon as the server confirms, so it
   never sits at PENDING until a slow full refresh/reload finishes. */
function markRowCancelled(button) {
  const row = button?.closest("tr");
  if (row?.cells?.[2]) row.cells[2].textContent = "CANCELLED";
  button?.remove();
}

async function cancelBorrowRequest(id, button) {
  if (button) button.disabled = true;
  try {
    await api("/borrow-requests/" + id + "/cancel", { method: "POST" });
    cancelledBorrowIds.add(id);
    myLibrarySeq++; // drop any in-flight refresh still holding PENDING
    markRowCancelled(button);
    showToast("Borrow request cancelled.");
    await refreshMyLibrary();
  } catch (error) {
    if (button) button.disabled = false;
    setText($("my-library-message"), "Cancel failed: " + error.message);
  }
}

async function cancelReservation(id, button) {
  if (button) button.disabled = true;
  try {
    await api("/reservations/" + id + "/cancel", { method: "POST" });
    cancelledReservationIds.add(id);
    myLibrarySeq++;
    markRowCancelled(button);
    showToast("Reservation cancelled.");
    await refreshMyLibrary();
  } catch (error) {
    if (button) button.disabled = false;
    setText($("my-library-message"), "Cancel failed: " + error.message);
  }
}

export function initMyLibrary() {
  on("my-library:reload", refreshMyLibrary);
  window.addEventListener("hashchange", () => {
    if (["#/loans", "#/reservations", "#/fines"].includes(window.location.hash)) {
      refreshMyLibrary();
    }
  });
  $("loans-tab-active")?.addEventListener("click", () => selectLoanTab("active"));
  $("loans-tab-history")?.addEventListener("click", () => selectLoanTab("history"));
}

export { refreshMyLibrary };
