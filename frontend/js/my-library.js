/* Member self-service: personal loans, fines, reservations and history.
   API payloads are normalized here because JDBC-backed endpoints use snake_case. */
import { api } from "./api.js";
import { on } from "./events.js";
import { state } from "./state.js";
import { $, actionButton, el, orDash, setText, showToast, textRow } from "./ui.js";

const MAX_BOOKS = { STUDENT: 4, TEACHER: 1, GENERAL: 2, ADMIN_STAFF: 4 };
const LOAN_PERIOD = { STUDENT: "15 days", TEACHER: "6 months", GENERAL: "14 days", ADMIN_STAFF: "30 days" };
const MAX_RENEWALS = 2;
let refreshVersion = 0;

function value(row, ...keys) {
  for (const key of keys) if (row?.[key] !== undefined && row[key] !== null) return row[key];
  return null;
}

function normaliseLoan(row) {
  return {
    id: value(row, "id", "borrowingId", "borrowing_id"),
    bookTitle: value(row, "bookTitle", "title", "book_title"),
    bookId: value(row, "bookId", "book_id"),
    accessionNumber: value(row, "accessionNumber", "accession_number"),
    issueDate: value(row, "issueDate", "issue_date"),
    dueDate: value(row, "dueDate", "due_date"),
    returnDate: value(row, "returnDate", "return_date"),
    renewalCount: Number(value(row, "renewalCount", "renewal_count") ?? 0),
    status: value(row, "status", "current_status", "borrowing_status")
  };
}

function normaliseFine(row) {
  return {
    id: value(row, "id", "fineId", "fine_id"),
    borrowingId: value(row, "borrowingId", "borrowing_id"),
    title: value(row, "title", "bookTitle", "book_title"),
    amount: Number(value(row, "amount", "fineAmount", "fine_amount") ?? 0),
    paidAmount: Number(value(row, "paidAmount", "totalPaid", "total_paid") ?? 0),
    balanceDue: Number(value(row, "balanceDue", "balance_due") ?? 0),
    status: value(row, "status", "fineStatus", "fine_status"),
    createdAt: value(row, "createdAt", "assessedAt", "assessed_at")
  };
}

function normaliseReservation(row) {
  return {
    id: value(row, "id", "reservationId", "reservation_id"),
    bookId: value(row, "bookId", "book_id"),
    bookTitle: value(row, "bookTitle", "title", "book_title"),
    reservationDate: value(row, "reservationDate", "reservation_date"),
    status: value(row, "status", "reservationStatus", "reservation_status")
  };
}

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

function fillMemberTable(bodyId, emptyId, rows, renderRow) {
  const body = $(bodyId);
  body.replaceChildren();
  const empty = rows.length === 0;
  body.closest(".table-scroll").hidden = empty;
  $(emptyId).hidden = !empty;
  if (!empty) rows.forEach(item => body.append(renderRow(item)));
}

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
  const [badgeClass, badgeText] = loanBadge(loan);
  row.append(el("td").appendChild(el("span", badgeClass, badgeText)).parentElement);
  row.append(el("td", null, loan.renewalCount + " of " + MAX_RENEWALS));
  return row;
}

function fillLoanSummary(loans, fines, unpaidTotal) {
  const soon = loans.filter(loan => { const d = daysUntil(loan.dueDate); return d !== null && d >= 0 && d <= 3; }).length;
  const overdue = loans.filter(loan => { const d = daysUntil(loan.dueDate); return d !== null && d < 0; }).length;
  setText($("loans-stat-active"), String(loans.length));
  setText($("loans-stat-soon"), String(soon));
  setText($("loans-stat-overdue"), String(overdue));
  setText($("loans-stat-fines"), unpaidTotal + " BDT");
  const type = String(state.me?.memberType ?? "").toUpperCase();
  if (MAX_BOOKS[type]) {
    setText($("loans-stat-active-label"), "Active loans (max " + MAX_BOOKS[type] + ")");
    setText($("loans-limit-books"), MAX_BOOKS[type] + (MAX_BOOKS[type] === 1 ? " book" : " books") + " at a time");
    setText($("loans-limit-days"), LOAN_PERIOD[type] + " per loan");
  }
}

function clearMemberData() {
  ["my-loans-body", "my-fines-body", "my-reservations-body", "my-history-body"].forEach(id => $(id).replaceChildren());
  ["loans-empty", "fines-empty", "reservations-empty", "history-empty"].forEach(id => { $(id).hidden = false; });
  ["loans-stat-active", "loans-stat-soon", "loans-stat-overdue"].forEach(id => setText($(id), "0"));
  setText($("loans-stat-fines"), "0 BDT");
  setText($("my-fine-total"), "Unpaid fines: 0 BDT");
}

function selectLoanTab(which) {
  const active = which === "active";
  $("loans-tab-active").setAttribute("aria-selected", String(active));
  $("loans-tab-history").setAttribute("aria-selected", String(!active));
  $("loans-panel-active").hidden = !active;
  $("loans-panel-history").hidden = active;
}

async function refreshMyLibrary() {
  const version = ++refreshVersion;
  const section = $("my-library");
  const memberId = state.me?.memberId;
  const linkNotice = $("member-link-required");

  if (!state.me) {
    clearMemberData();
    section.hidden = true;
    if (linkNotice) linkNotice.hidden = true;
    ["view-loans", "view-reservations", "view-fines-member"].forEach(id => { $(id).hidden = false; });
    setText($("my-library-message"), "");
    return;
  }

  section.hidden = false;
  if (memberId == null) {
    clearMemberData();
    if (linkNotice) linkNotice.hidden = false;
    ["view-loans", "view-reservations", "view-fines-member"].forEach(id => { $(id).hidden = true; });
    setText($("my-library-message"), "");
    return;
  }

  if (linkNotice) linkNotice.hidden = true;
  ["view-loans", "view-reservations", "view-fines-member"].forEach(id => { $(id).hidden = false; });
  try {
    const [loanRows, fineRows, reservationRows] = await Promise.all([
      api("/borrowings/my"), api("/fines/my"), api("/reservations/my")
    ]);
    if (version !== refreshVersion || state.me?.memberId !== memberId) return;
    if (!Array.isArray(loanRows) || !Array.isArray(fineRows) || !Array.isArray(reservationRows)) {
      throw new Error("Unexpected library response format");
    }
    const loans = loanRows.map(normaliseLoan);
    const fines = fineRows.map(normaliseFine);
    const reservations = reservationRows.map(normaliseReservation);
    const unpaidTotal = fines.filter(f => ["UNPAID", "PARTIALLY_PAID"].includes(String(f.status).toUpperCase()))
      .reduce((sum, fine) => sum + Math.max(0, fine.balanceDue), 0);
    setText($("my-fine-total"), "Unpaid fines: " + unpaidTotal.toFixed(2) + " BDT");
    fillLoanSummary(loans, fines, unpaidTotal);
    fillMemberTable("my-loans-body", "loans-empty", loans, loan => loanRow(loan, "dueDate"));
    fillMemberTable("my-fines-body", "fines-empty", fines, fine => textRow([
      fine.title || ("Borrowing #" + fine.borrowingId), fine.amount.toFixed(2),
      fine.paidAmount.toFixed(2), fine.status || "—", orDash(fine.createdAt)
    ]));
    fillMemberTable("my-reservations-body", "reservations-empty", reservations, reservation => {
      const row = textRow([
        reservation.bookTitle || ("Book #" + reservation.bookId),
        formatDay(reservation.reservationDate), reservation.status || "—"
      ]);
      const cell = el("td");
      if (reservation.status === "PENDING") {
        cell.append(actionButton("Cancel", () => cancelReservation(reservation.id)));
      }
      row.append(cell);
      return row;
    });
    setText($("my-library-message"), "");
  } catch (error) {
    if (version !== refreshVersion || state.me?.memberId !== memberId) return;
    clearMemberData();
    setText($("my-library-message"), "Could not load your library data. Please refresh or sign in again. (" + error.message + ")");
    return;
  }

  try {
    const history = await api("/members/my-history");
    if (version !== refreshVersion || state.me?.memberId !== memberId) return;
    const returned = (history || []).map(normaliseLoan).filter(loan => loan.returnDate);
    fillMemberTable("my-history-body", "history-empty", returned, loan => loanRow(loan, "returnDate"));
  } catch (_) {
    if (version !== refreshVersion || state.me?.memberId !== memberId) return;
    fillMemberTable("my-history-body", "history-empty", [], loan => loanRow(loan, "returnDate"));
  }
}

async function cancelReservation(id) {
  try {
    await api("/reservations/" + encodeURIComponent(id) + "/cancel", { method: "POST" });
    showToast("Reservation cancelled.");
    await refreshMyLibrary();
  } catch (error) {
    setText($("my-library-message"), "Cancel failed: " + error.message);
  }
}

export function initMyLibrary() {
  on("auth:changed", refreshMyLibrary);
  on("my-library:reload", refreshMyLibrary);
  $("loans-tab-active")?.addEventListener("click", () => selectLoanTab("active"));
  $("loans-tab-history")?.addEventListener("click", () => selectLoanTab("history"));
}

export { refreshMyLibrary };
