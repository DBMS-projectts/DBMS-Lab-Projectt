/* Circulation desk (staff only): issue and return at the desk, member fine
   lookup with payment and waivers, and the built-in reports. Every action is
   authorized by the backend; this page only renders what staff may do. */
import { api, apiBlob } from "./api.js?v=20261218-refreshswr";
import { isStaff, state } from "./state.js";
import { $, actionButton, closeDialog, downloadBlob, el, openDialog, orDash, setText, showToast, textRow, withBusy, withBusyButton } from "./ui.js";

const REPORT_LABELS = {
  "inventory": "Available books", "borrowing-history": "Borrowing history",
  "overdue": "Overdue books", "member-activity": "Member activity",
  "fine-collection": "Fine collection", "most-borrowed": "Most borrowed books",
  "reservations": "Reservations"
};
let reportTypes = [];
let trackingRows = [];

/* Render data rows only. Each view owns its empty state: with no rows the
   table hides and a one-line message shows instead of an empty table. */
function fillRows(bodyId, rows, renderRow) {
  const body = $(bodyId);
  body.replaceChildren();
  rows.forEach((item, index) => {
    const row = renderRow(item);
    /* Row entrance stagger (motion.css); capped so long lists stay snappy. */
    row.style.setProperty("--row-delay", Math.min(index, 12) * 35 + "ms");
    body.append(row);
  });
}

function setDeskCount(countId, count) {
  const badge = $(countId);
  if (badge) setText(badge, count ? String(count) : "");
}

function setTableEmpty(bodyId, emptyId, empty, emptyText) {
  $(bodyId).closest(".table-scroll").hidden = empty;
  const line = $(emptyId);
  /* Empty states may carry a floating icon; only the text span changes. */
  if (emptyText != null) setText(line.querySelector(".empty-text") || line, emptyText);
  line.hidden = !empty;
}


/* Evaluation-friendly formatting: timestamps in Asia/Dhaka (API sends UTC),
   plain dates as 13 Dec 2026. Never invents data: missing stays a dash. */
const DHAKA = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka",
  day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
const DATE_ONLY = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka",
  day: "2-digit", month: "short", year: "numeric" });
function fmtDateTime(value) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : DHAKA.format(d);
}
function fmtDate(value) {
  if (!value) return "—";
  const d = new Date(String(value).slice(0, 10) + "T00:00:00+06:00");
  return Number.isNaN(d.getTime()) ? String(value) : DATE_ONLY.format(d);
}

/* Fallback when student record is unlinked / backend older: derive ID,
   department, batch/session from IIUC email prefix (c251010@...). */
const DEPT_BY_PREFIX = [["ET","EEE"],["EB","EB"],["CE","CE"],["CC","CCE"],["TE","ETE"],["EL","ELL"],["HS","SHIS"],["C","CSE"],["E","EEE"],["T","ETE"],["B","BBA"],["L","LLB"],["P","PHARM"],["N","ELL"],["Q","QSIS"],["D","DIS"],["A","ALL"],["I","ALL"]];
function derivedStudent(row) {
  const raw = String(row.studentId || String(row.studentEmail || row.memberEmail || "").split("@")[0] || "").toUpperCase();
  const m = raw.match(/^([A-Z]{1,3})(\d{2})([13])(\d{3})$/);
  if (!m) return {};
  const dept = (DEPT_BY_PREFIX.find(([p]) => raw.startsWith(p)) || [])[1];
  const session = m[3] === "1" ? "Spring" : "Autumn";
  const year = 2000 + Number(m[2]);
  return { studentId: raw, departmentCode: dept, academicSession: session,
    admissionYear: year, batch: session + " " + year };
}
function studentField(row, field) { return row[field] || derivedStudent(row)[field]; }
/* Session shown once, department never repeated inside it: stored batch
   text is often "CSE Spring 2025" (department already in its own column)
   and can carry a wrong session, so the student ID wins when it parses
   (C251035 = 2025, semester 1 = Spring; semester 3 = Autumn). Stored
   text is only a fallback, cleaned of any leading department code. */
function sessionLabel(row, stored) {
  const d = derivedStudent(row);
  if (d.academicSession && d.admissionYear)
    return d.academicSession + " " + d.admissionYear;
  const text = String(stored || row.batch || row.semester || "").trim();
  const m = text.match(/(Spring|Autumn|Fall|Summer)\s+(\d{4})/i);
  if (m) return m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() + " " + m[2];
  const dept = row.departmentCode || row.departmentName || d.departmentCode;
  const cleaned = dept && text.toUpperCase().startsWith(String(dept).toUpperCase())
    ? text.slice(String(dept).length).replace(/^[\s·\-–]+/, "").trim() : text;
  if (cleaned && cleaned.toUpperCase() !== String(dept || "").toUpperCase())
    return cleaned;
  const session = row.academicSession || d.academicSession;
  const year = row.admissionYear || d.admissionYear;
  return session && year ? session + " " + year : (session || (year ? String(year) : null));
}
function deptCell(row) {
  const d = derivedStudent(row);
  const dept = row.departmentCode || row.departmentName || d.departmentCode;
  const parts = [dept, sessionLabel(row)].filter(Boolean);
  return parts.length ? parts.join("\n") : "—";
}
function batchSession(row) {
  return sessionLabel(row) || "—";
}
function contactCell(row) {
  const parts = [row.studentEmail || row.memberEmail, row.memberPhone].filter(Boolean);
  return parts.length ? parts.join(" · ") : "—";
}
function loanText(row) {
  const loan = row.loanDays == null ? "—" : row.loanDays + " days";
  return Number(row.overdueDays) > 0 ? loan + " (" + row.overdueDays + " overdue)" : loan;
}
function setSummary(id, text) { const n = $(id); if (n) setText(n, text); }

/* A 401 means the staff session expired (auth.js already shows the
   sign-in prompt); never surface raw "HTTP 401" text on the desk. */
function friendlyError(error) {
  return error?.status === 401
    ? "Your session expired. Please sign in again."
    : error.message;
}

async function refreshCirculation() {
  /* #circulation is the router wrapper for the desk views; the router picks
     which child view (desk / fines / reports) is on screen. */
  const section = $("circulation");
  if (!isStaff()) { section.hidden = true; return; }
  section.hidden = false;
  /* Start every desk fetch together: they used to run one after
     another (6 sequential round trips, borrowings/returned fetched
     twice for tracking), so sections popped in staggered seconds
     apart on the Render->Aiven path. Renders below still run in
     order, but the network waits overlap. */
  const requestsP = api("/borrow-requests");
  const loansP = api("/borrowings");
  const returnedP = api("/borrowings/returned");
  const finesP = api("/fines").catch(() => null);
  const reportTypesP = api("/reports/types").catch(() => null);
  /* loadFines/loadReportTypes below re-ask api() for the same paths;
     in-flight GET dedupe in api.js shares these requests. */
  void finesP; void reportTypesP;
  let activeLoans = null;
  let returnedLoans = null;
  try {
    const requests = await requestsP;
    const pending = requests.filter(r => r.status === "PENDING");
    setDeskCount("desk-requests-count", pending.length);
    setTableEmpty("desk-requests-body", "desk-requests-empty", requests.length === 0);
    setSummary("desk-requests-summary",
      requests.length + " requests · " + pending.length + " pending · " +
      requests.filter(r => r.status === "APPROVED").length + " approved · " +
      requests.filter(r => r.status === "REJECTED").length + " rejected");
    fillRows("desk-requests-body", requests, request => {
      const row = textRow([request.memberName || ("Member #" + request.memberId),
        orDash(studentField(request, "studentId")),
        studentField(request, "departmentCode") || request.departmentName || "—",
        batchSession(request) + " · " + (request.memberType || "—"),
        contactCell(request),
        (request.bookTitle || ("Book #" + request.bookId)) + " · " +
          (request.availableCopies ?? "—") + " of " + (request.totalCopies ?? "—") + " copies",
        fmtDateTime(request.requestedAt) + (request.decidedAt ? " · Decided " + fmtDateTime(request.decidedAt) +
          (request.decidedByName ? " by " + request.decidedByName : "") +
          (request.accessionNumber ? " · " + request.accessionNumber : "") +
          (request.status === "REJECTED" && request.rejectionReason
            ? " · Rejected: " + (REJECTION_LABELS[request.rejectionReason] || request.rejectionReason) +
              (request.rejectionMessage ? " — " + request.rejectionMessage : "")
            : "") : ""),
        request.status === "PENDING" && (request.activeBorrowingId || issuedForRequest.has(request.id))
          ? "ISSUED — click Approve" : request.status]);
      const cell = document.createElement("td");
      if (request.status === "PENDING") cell.append(
        actionButton("Approve", event => approveRequest(request, event.currentTarget)),
        document.createTextNode(" "),
        actionButton("Reject", () => openRejectDialog(request)));
      row.append(cell); return row;
    });
  } catch (error) {
    setText($("circulation-message"), "Could not load borrow requests: " + friendlyError(error));
  }
  try {
    const loans = activeLoans = await loansP;
    setDeskCount("desk-loans-count", loans.length);
    setTableEmpty("desk-loans-body", "desk-loans-empty", loans.length === 0);
    setSummary("desk-loans-summary",
      loans.length + " active · " + loans.filter(l => Number(l.overdueDays) > 0).length +
      " overdue · accruing fine " +
      loans.reduce((sum, l) => sum + (Number(l.accruingFine) || 0), 0).toFixed(2) + " BDT");
    fillRows("desk-loans-body", loans, loan => {
      const row = textRow([
        (loan.memberName || ("Member #" + loan.memberId)) + " · " + (loan.memberType || "—"),
        orDash(studentField(loan, "studentId")), deptCell(loan),
        (loan.bookTitle || ("Book #" + loan.bookId)) + " · " +
          orDash(loan.accessionNumber) + (loan.copyStatus ? " (" + loan.copyStatus + ")" : ""),
        "Issued " + fmtDate(loan.issueDate) + " · Due " + fmtDate(loan.dueDate),
        Number(loan.overdueDays) > 0 ? loan.overdueDays + " days overdue"
          : (loan.daysRemaining ?? "—") + " days left",
        (loan.renewalCount ?? 0) + " / 2",
        Number(loan.accruingFine) > 0
          ? loan.accruingFine + " BDT (" + loan.overdueDays + " days overdue)"
          : "0 BDT"
      ]);
      const cell = document.createElement("td");
      cell.append(
        actionButton("Return", event => deskReturn(loan.id, event.currentTarget)),
        document.createTextNode(" "),
        actionButton("Renew", event => deskRenew(loan.id, event.currentTarget)));
      row.append(cell);
      return row;
    });
  } catch (error) {
    setText($("circulation-message"), "Could not load active loans: " + friendlyError(error));
  }
  try {
    const returned = returnedLoans = await returnedP;
    setDeskCount("desk-returned-count", returned.length);
    setTableEmpty("desk-returned-body", "desk-returned-empty", returned.length === 0);
    setSummary("desk-returned-summary",
      returned.length + " returned · " +
      returned.filter(l => l.fineId && l.fineStatus !== "PAID" && l.fineStatus !== "WAIVED").length +
      " fines open · balance " +
      returned.reduce((sum, l) => sum + (Number(l.fineBalance) || 0), 0).toFixed(2) + " BDT");
    fillRows("desk-returned-body", returned, loan => {
      const row = textRow([
        loan.memberName || ("Member #" + loan.memberId), orDash(studentField(loan, "studentId")), deptCell(loan),
        (loan.bookTitle || ("Book #" + loan.bookId)) + " · " +
          orDash(loan.accessionNumber) + (loan.copyStatus ? " (" + loan.copyStatus + ")" : ""),
        "Issued " + fmtDate(loan.issueDate) + " · Due " + fmtDate(loan.dueDate) +
          " · Returned " + fmtDate(loan.returnDate),
        loanText(loan) + " · Renewals " + (loan.renewalCount ?? 0) + " / 2",
        loan.fineId ? loan.fineAmount + " BDT (balance " + loan.fineBalance + " BDT)" : "No fine",
        loan.fineStatus || "—"
      ]);
      const statusCell = row.children[7];
      const badge = el("span", "loan-badge " + (loan.fineStatus === "PAID" || loan.fineStatus === "WAIVED" ? "ok" : loan.fineId ? "bad" : "warn"), loan.fineStatus || "—");
      statusCell.replaceChildren(badge);
      const cell = document.createElement("td");
      if (loan.fineId && loan.fineStatus !== "PAID" && loan.fineStatus !== "WAIVED") {
        const amount = document.createElement("input");
        amount.type = "number";
        amount.min = "0.01";
        amount.step = "0.01";
        amount.max = loan.fineBalance;
        amount.value = loan.fineBalance;
        amount.setAttribute("aria-label", "Payment amount for fine " + loan.fineId);
        cell.append(
          amount, document.createTextNode(" "),
          actionButton("Pay cash", event => payReturnedFine(loan, amount, event.currentTarget)),
          document.createTextNode(" "),
          actionButton("Waive", event => waiveReturnedFine(loan.fineId, event.currentTarget)));
      }
      row.append(cell);
      return row;
    });
  } catch (error) {
    setText($("circulation-message"), "Could not load returned books: " + friendlyError(error));
  }
  try {
    const [active, returned] = [activeLoans ?? await loansP,
      returnedLoans ?? await returnedP];
    trackingRows = [
      ...active.map(l => ({ ...l, trackingStatus: Number(l.overdueDays) > 0 ? "OVERDUE" : "ACTIVE",
        fineText: Number(l.accruingFine) > 0 ? l.accruingFine + " BDT accruing" : "0 BDT" })),
      ...returned.map(l => ({ ...l, trackingStatus: "RETURNED",
        fineText: l.fineId ? l.fineAmount + " BDT (" + (l.fineStatus || "") + ")" : "No fine" }))
    ];
    renderTracking();
  } catch (_) { /* active/returned sections above already reported errors */ }
  await Promise.allSettled([loadFines(), loadReportTypes()]);
}

/* Load the report list for the dropdown. This runs on every refresh AND
   whenever the reports view is opened: a single failed fetch during a
   backend deploy/cold start must not leave the dropdown empty for the
   whole session (the old code swallowed the error and never retried). */
async function loadReportTypes() {
  try {
    const result = await api("/reports/types");
    reportTypes = result.types || [];
    const select = $("report-type");
    const previous = select.value;
    select.replaceChildren();
    reportTypes.forEach(type => select.add(new Option(REPORT_LABELS[type] || type, type)));
    if (reportTypes.includes(previous)) select.value = previous;
    if (reportTypes.length) setText($("report-empty"), "Choose a report, then select View.");
  } catch (error) {
    if (!$("report-type").options.length) {
      setText($("report-empty"),
        "Could not load the report list: " + error.message + " Reopen this page to retry.");
    }
  }
}

function renderTracking() {
  const query = ($("tracking-search")?.value || "").trim().toLowerCase();
  const filter = $("tracking-filter")?.value || "";
  const rows = trackingRows.filter(loan => {
    if (filter && loan.trackingStatus !== filter) return false;
    if (!query) return true;
    return [loan.memberName, loan.studentId, loan.departmentCode, loan.memberType, loan.bookTitle, loan.accessionNumber]
      .some(v => String(v ?? "").toLowerCase().includes(query));
  });
  setDeskCount("desk-tracking-count", rows.length);
  setTableEmpty("desk-tracking-body", "desk-tracking-empty", rows.length === 0);
  setSummary("desk-tracking-summary",
    trackingRows.length + " total · " +
    trackingRows.filter(l => l.trackingStatus === "ACTIVE").length + " borrowed · " +
    trackingRows.filter(l => l.trackingStatus === "OVERDUE").length + " overdue · " +
    trackingRows.filter(l => l.trackingStatus === "RETURNED").length + " returned");
  fillRows("desk-tracking-body", rows, loan => {
    const row = textRow([loan.memberName || ("Member #" + loan.memberId), orDash(studentField(loan, "studentId")), deptCell(loan),
      (loan.bookTitle || ("Book #" + loan.bookId)) + " · " +
        orDash(loan.accessionNumber) + (loan.copyStatus ? " (" + loan.copyStatus + ")" : ""),
      "Issued " + fmtDate(loan.issueDate) + " · Due " + fmtDate(loan.dueDate) +
        (loan.returnDate ? " · Returned " + fmtDate(loan.returnDate) : ""),
      loanText(loan) + " · Renewals " + (loan.renewalCount ?? 0) + " / 2",
      loan.trackingStatus, loan.fineText]);
    const cell = document.createElement("td");
    if (loan.trackingStatus !== "RETURNED") cell.append(actionButton("Return", event => deskReturn(loan.id, event.currentTarget)));
    row.append(cell); return row;
  });
}

/* Approve workflow (Nabir): only Approve + Reject, no dialog.
   1st Approve click fills the TOP Issue form with student ID + ISBN,
   scrolls/focuses it; admin clicks Issue book there. After a successful
   issue (or if an active loan already exists) Approve approves. */
let approveTarget = null;
const issuedForRequest = new Map();
function approveRequest(request, button) {
  const studentId = studentField(request, "studentId") || "";
  const alreadyIssued = issuedForRequest.has(request.id) || request.activeBorrowingId;
  /* After issue, availableAccession points at a DIFFERENT copy (or none):
     sending it made approve fail ISBN mismatch forever. Verify with the
     book ISBN, which the backend matches against the issued loan. */
  const isbn = alreadyIssued ? (request.isbn || "") : (request.availableAccession || request.isbn || "");
  if (alreadyIssued) {
    return withBusyButton(button, async () => {
      try {
        await api("/borrow-requests/" + request.id + "/approve", {
          method: "POST", body: JSON.stringify({ isbn, studentId }) });
        issuedForRequest.delete(request.id); approveTarget = null;
        showToast("Request approved.");
        await refreshCirculation();
      } catch (error) { showToast("Approval blocked: " + error.message, "error"); }
    });
  }
  approveTarget = { request, studentId, isbn };
  const form = $("issue-form");
  form.elements.memberLookup.value = studentId;
  form.elements.bookLookup.value = isbn;
  form.scrollIntoView({ behavior: "smooth", block: "center" });
  showToast("Issue form filled: click Issue book, then click Approve again.");
  setTimeout(() => form.querySelector("button[type=submit], button")?.focus(), 350);
}
/* Rejection reasons: admin picks one, a professional message is
   generated (editable), Confirm Rejection saves reason + final
   message + date. Approve workflow above is untouched. */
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
function rejectionMessage(reason, request) {
  const book = request.bookTitle || "the requested book";
  const name = request.memberName || "there";
  const opening = "Dear " + name + ", your borrow request for \"" + book + "\" could not be approved";
  const body = {
    BOOK_UNAVAILABLE: " because no copy is available at the moment. Please reserve the book or try again later.",
    BORROWING_LIMIT_REACHED: " because you have reached your borrowing limit. Please return a book first, then request again.",
    OVERDUE_BOOK: " because you have an overdue book. Please return it to the library desk, then request again.",
    UNPAID_FINE: " because you have an unpaid library fine. Please clear the fine at the desk, then request again.",
    INCOMPLETE_INFORMATION: " because some required information is incomplete. Please check your profile details and contact the library desk.",
    DUPLICATE_REQUEST: " because a similar request is already being processed. Please wait for the earlier request to be decided.",
    MEMBERSHIP_NOT_ACTIVE: " because your library membership is not active. Please contact the library desk to reactivate it.",
    OTHER: ". Please contact the library desk for more information."
  }[reason] || ".";
  return opening + body + " Thank you for using the IIUC Library.";
}
let rejectTarget = null;
let rejectDirty = false;   /* admin edited the message since reason select */
let rejectAiSeq = 0;       /* ignore stale AI responses */
function syncRejectConfirm() {
  const ready = $("reject-reason").value && $("reject-message").value.trim();
  $("reject-confirm").disabled = !ready;
}
function openRejectDialog(request) {
  rejectTarget = request;
  setText($("reject-dialog-summary"),
    (request.memberName || ("Member #" + request.memberId)) + " · " +
    (request.bookTitle || ("Book #" + request.bookId)));
  $("reject-reason").value = "";
  $("reject-message").value = "";
  rejectDirty = false;
  rejectAiSeq++;
  setText($("reject-ai-status"), "");
  $("reject-ai-regenerate").disabled = true;
  setText($("reject-dialog-error"), "");
  syncRejectConfirm();
  openDialog($("reject-dialog"));
  $("reject-reason").focus();
}
async function loadAiSuggestion(force) {
  const reason = $("reject-reason").value;
  if (!reason || !rejectTarget) return;
  const seq = ++rejectAiSeq;
  const target = rejectTarget;
  $("reject-ai-regenerate").disabled = true;
  setText($("reject-ai-status"), "AI suggestion loading\u2026");
  try {
    const result = await api("/borrow-requests/" + target.id + "/rejection-message-suggestion", {
      method: "POST", body: JSON.stringify({ reason }) });
    if (seq !== rejectAiSeq || rejectTarget !== target) return;
    if (result && result.message && (force || !rejectDirty)) {
      $("reject-message").value = result.message;
      rejectDirty = false;
      setText($("reject-ai-status"), result.source === "AI"
        ? "AI suggestion \u2014 you can edit it before confirming."
        : "Template message \u2014 AI unavailable right now. You can edit it.");
    } else {
      setText($("reject-ai-status"), "AI suggestion ready \u2014 your edited message was kept.");
    }
  } catch (error) {
    if (seq !== rejectAiSeq || rejectTarget !== target) return;
    setText($("reject-ai-status"), "AI unavailable \u2014 template message kept. You can edit it.");
  } finally {
    if (seq === rejectAiSeq && rejectTarget === target)
      $("reject-ai-regenerate").disabled = !$("reject-reason").value;
    syncRejectConfirm();
  }
}
function initRejectDialog() {
  const dialog = $("reject-dialog");
  if (!dialog || dialog.dataset.wired) return;
  dialog.dataset.wired = "1";
  $("reject-reason").addEventListener("change", () => {
    const reason = $("reject-reason").value;
    if (reason && rejectTarget) {
      /* Template instantly, then AI prediction replaces it (Copilot-style)
         unless the admin starts editing first. */
      $("reject-message").value = rejectionMessage(reason, rejectTarget);
      rejectDirty = false;
      loadAiSuggestion(false);
    }
    syncRejectConfirm();
  });
  $("reject-message").addEventListener("input", () => {
    rejectDirty = true;
    syncRejectConfirm();
  });
  $("reject-ai-regenerate").addEventListener("click", () => loadAiSuggestion(true));
  $("reject-cancel").addEventListener("click", () => { rejectTarget = null; rejectAiSeq++; closeDialog(dialog); });
  dialog.addEventListener("cancel", () => { rejectTarget = null; rejectAiSeq++; });
  $("reject-confirm").addEventListener("click", async event => {
    if (!rejectTarget) return;
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await api("/borrow-requests/" + rejectTarget.id + "/reject", {
        method: "POST",
        body: JSON.stringify({ reason: $("reject-reason").value,
          message: $("reject-message").value.trim() }) });
      rejectTarget = null;
      closeDialog(dialog);
      showToast("Request rejected. The student can see the reason in My borrow requests.");
      await refreshCirculation();
    } catch (error) {
      setText($("reject-dialog-error"), "Rejection failed: " + error.message);
      syncRejectConfirm();
    }
  });
}

async function deskReturn(id, button) {
  return withBusyButton(button, async () => {
  try {
    const result = await api("/borrowings/" + id + "/return", { method: "POST" });
    showToast(result.fineAmount > 0
      ? "Returned. Late fine created: " + result.fineAmount + " BDT (fine #" + result.fineId + ")."
      : "Returned with no fine.");
    await refreshCirculation();
  } catch (error) { setText($("circulation-message"), "Return failed: " + error.message); }
  });
}

async function deskRenew(id, button) {
  return withBusyButton(button, async () => {
  try {
    const result = await api("/borrowings/" + id + "/renew", { method: "POST" });
    showToast("Renewed. New due date: " + (result.due_date ?? result.dueDate) + ".");
    await refreshCirculation();
  } catch (error) { setText($("circulation-message"), "Renew failed: " + error.message); }
  });
}

async function deskIssue(event) {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  try {
    const result = await api("/borrowings/issue-by-lookup", {
      method: "POST",
      body: JSON.stringify({ memberLookup: String(data.get("memberLookup")).trim(),
        bookLookup: String(data.get("bookLookup")).trim() })
    });
    showToast((result.alreadyIssued ? "Already issued. Due date: " : "Issued. Due date: ") + (result.due_date ?? result.dueDate) + " (loan #" + (result.borrowing_id ?? result.id) + ").");
    if (approveTarget) {
      issuedForRequest.set(approveTarget.request.id, result.borrowing_id ?? result.id);
      showToast("Book issued. Now click Approve on the borrow request.");
    }
    event.currentTarget.reset();
    await refreshCirculation();
  } catch (error) { setText($("circulation-message"), "Issue failed: " + error.message);
    showToast("Issue failed: " + error.message, "error"); }
}

/* Member fines: every fine loads automatically when staff open the
   page; the search box only filters the loaded list (student ID with
   or without its letter prefix, member ID, email or full name).
   Empty search shows all fines again. */
let allFines = null;

/* Accept both the enriched camelCase fields and snake_case, and never
   render "undefined": while a backend deploy is still rolling out the
   old /api/fines response has no member/book fields, so those cells
   fall back to a dash / "details unavailable" instead. */
function fineField(fine, ...names) {
  for (const name of names) {
    if (fine[name] != null && fine[name] !== "") return fine[name];
  }
  return null;
}
function fineMemberId(fine) { return fineField(fine, "memberId", "member_id"); }
function fineIdOf(fine) { return fineField(fine, "fine_id", "fineId"); }
function fineMoney(value) {
  const amount = Number(value);
  return value == null || !Number.isFinite(amount)
    ? "\u2014" : amount.toFixed(2) + " BDT";
}

function fineMatches(fine, query) {
  if (!query) return true;
  const haystack = [
    fineField(fine, "memberName", "member_name", "full_name"),
    fineField(fine, "memberEmail", "member_email", "email"),
    fineField(fine, "studentId", "student_id"),
    fineField(fine, "departmentCode", "department_code"),
    fineField(fine, "departmentName", "department_name"),
    fineField(fine, "semester"),
    fineMemberId(fine), fineIdOf(fine),
    fineField(fine, "title", "book_title")
  ].filter(value => value != null).join(" ").toLowerCase();
  return haystack.includes(query);
}

/* "Issued 08 Nov 2026 · Due 23 Nov 2026 · Returned 05 Dec 2026 ·
   12 days late × 1.00 BDT/day = 12.00 BDT" — omitted while an older
   backend deploy has not sent the date fields yet. */
function fineDetailLine(fine) {
  const issueDate = fineField(fine, "issueDate", "issue_date");
  const dueDate = fineField(fine, "dueDate", "due_date");
  const returnDate = fineField(fine, "returnDate", "return_date");
  const lateDays = fineField(fine, "lateDays", "late_days");
  const finePerDay = fineField(fine, "finePerDay", "fine_per_day");
  if (!issueDate && !dueDate && lateDays == null) return null;
  const parts = [];
  if (issueDate) parts.push("Issued " + fmtDate(issueDate));
  if (dueDate) parts.push("Due " + fmtDate(dueDate));
  parts.push(returnDate ? "Returned " + fmtDate(returnDate) : "Not returned yet");
  if (lateDays != null) {
    let calc = lateDays + (Number(lateDays) === 1 ? " day late" : " days late");
    if (finePerDay != null && Number.isFinite(Number(finePerDay))) {
      calc += " \u00d7 " + Number(finePerDay).toFixed(2) + " BDT/day" +
        " = " + fineMoney(fine.fine_amount);
    }
    parts.push(calc);
  }
  return parts.join(" \u00b7 ");
}

function renderFines() {
  if (allFines == null) return;
  const query = ($("fine-search")?.value || "").trim().toLowerCase();
  /* A short pure number that is a real member ID (e.g. 1) means that
     member exactly, not every student ID containing the digit. */
  const exactMember = /^\d{1,3}$/.test(query) &&
    allFines.some(fine => String(fineMemberId(fine)) === query);
  const fines = exactMember
    ? allFines.filter(fine => String(fineMemberId(fine)) === query)
    : allFines.filter(fine => fineMatches(fine, query));
  const outstanding = fines
    .filter(fine => fine.fine_status !== "PAID" && fine.fine_status !== "WAIVED")
    .reduce((sum, fine) => sum + (Number(fine.balance_due) || 0), 0);
  setText($("desk-fine-total"),
    (query ? fines.length + " of " + allFines.length : fines.length) +
    (fines.length === 1 && !query ? " fine" : " fines") +
    " \u00b7 outstanding " + outstanding.toFixed(2) + " BDT");
  setTableEmpty("desk-fines-body", "desk-fines-empty", fines.length === 0,
    query ? "No fines match this search." : "No fines yet.");
  fillRows("desk-fines-body", fines, fine => {
    const fineId = fineIdOf(fine);
    const memberId = fineMemberId(fine);
    const memberName = fineField(fine, "memberName", "member_name", "full_name");
    const memberEmail = fineField(fine, "memberEmail", "member_email", "email");
    const studentId = fineField(fine, "studentId", "student_id") ||
      derivedStudent({ memberEmail }).studentId;
    const title = fineField(fine, "title", "book_title");
    const status = fine.fine_status || "\u2014";

    const row = document.createElement("tr");

    const memberCell = el("td", "fine-member");
    memberCell.append(
      el("strong", "fine-member-name",
        memberName || (memberId != null ? "Member #" + memberId : "Fine #" + fineId)),
      el("small", "fine-sub",
        memberName || memberId != null
          ? "Fine #" + fineId : "Member details unavailable"));
    row.append(memberCell);

    const derived = derivedStudent({ memberEmail, studentId });
    const department = fineField(fine, "departmentCode", "department_code") ||
      fineField(fine, "departmentName", "department_name") || derived.departmentCode;
    const semester = sessionLabel({ studentId, memberEmail, departmentCode: department },
      fineField(fine, "semester") || fineField(fine, "batch"));
    const studentCell = el("td", "fine-student");
    if (studentId || memberEmail || department || semester) {
      if (studentId) studentCell.append(el("strong", "fine-student-id", studentId));
      if (memberEmail) studentCell.append(el("small", "fine-sub", memberEmail));
      const deptSem = [department, semester].filter(Boolean).join(" \u00b7 ");
      if (deptSem) studentCell.append(el("small", "fine-sub fine-dept-sem", deptSem));
    } else {
      studentCell.textContent = "\u2014";
    }
    row.append(studentCell);

    const bookCell = el("td", "fine-book");
    bookCell.append(el("strong", "fine-book-title", title || "\u2014"));
    const detail = fineDetailLine(fine);
    if (detail) bookCell.append(el("small", "fine-sub fine-detail", detail));
    row.append(bookCell);
    row.append(el("td", "fine-money", fineMoney(fine.fine_amount)));
    row.append(el("td", "fine-money", fineMoney(fine.total_paid)));
    row.append(el("td", "fine-money", fineMoney(fine.balance_due)));

    const statusCell = el("td", "fine-status");
    statusCell.append(el("span",
      "loan-badge " + (status === "PAID" || status === "WAIVED" ? "ok"
        : status === "PARTIALLY_PAID" ? "warn" : "bad"), status));
    row.append(statusCell);

    const cell = el("td", "fine-actions");
    if (status !== "PAID" && status !== "WAIVED") {
      const amount = document.createElement("input");
      amount.type = "number";
      amount.min = "0.01";
      amount.step = "0.01";
      amount.max = fine.balance_due;
      amount.value = fine.balance_due;
      amount.className = "fine-amount-input";
      amount.setAttribute("aria-label", "Payment amount for fine " + fineId);
      const inner = el("div", "fine-actions-inner");
      inner.append(amount,
        actionButton("Pay cash", event => payFine(fine, amount, event.currentTarget)),
        actionButton("Waive", event => waiveFine(fineId, event.currentTarget)));
      cell.append(inner);
    }
    row.append(cell);
    return row;
  });
}

async function loadFines() {
  if (!isStaff()) return;
  try {
    allFines = await api("/fines");
    renderFines();
  } catch (error) {
    setTableEmpty("desk-fines-body", "desk-fines-empty", true,
      "Could not load fines: " + friendlyError(error));
    setText($("circulation-message"), "Could not load fines: " + friendlyError(error));
  }
}

async function fineLookup(event) {
  event.preventDefault();
  if (allFines == null) await loadFines();
  else renderFines();
}

async function payFine(fine, amountInput, button) {
  return withBusyButton(button, async () => {
  const amount = Number(amountInput.value);
  if (!(amount > 0) || amount > Number(fine.balance_due)) {
    setText($("circulation-message"),
      "Payment amount must be between 0.01 and the balance " + fine.balance_due + " BDT.");
    return;
  }
  try {
    const result = await api("/fines/" + fine.fine_id + "/payments", {
      method: "POST", body: JSON.stringify({ amount, method: "CASH" })
    });
    showToast("Payment recorded. Fine status: " + result.status +
      ", balance due: " + result.balanceDue + " BDT.");
    await loadFines();
  } catch (error) { setText($("circulation-message"), "Payment failed: " + error.message); }
  });
}

async function waiveFine(fineId, button) {
  return withBusyButton(button, async () => {
  const reason = window.prompt("Reason for waiving this fine (required):");
  if (!reason || !reason.trim()) {
    setText($("circulation-message"), "Waiver cancelled: a reason is required.");
    return;
  }
  try {
    const result = await api("/fines/" + fineId + "/waive", {
      method: "POST", body: JSON.stringify({ reason: reason.trim() })
    });
    showToast("Fine waived. Status: " + (result.fineStatus || result.status) + ".");
    await loadFines();
  } catch (error) { setText($("circulation-message"), "Waiver failed: " + error.message); }
  });
}

async function payReturnedFine(loan, amountInput, button) {
  return withBusyButton(button, async () => {
  const amount = Number(amountInput.value);
  if (!(amount > 0) || amount > Number(loan.fineBalance)) {
    setText($("circulation-message"),
      "Payment amount must be between 0.01 and the balance " + loan.fineBalance + " BDT.");
    return;
  }
  try {
    const result = await api("/fines/" + loan.fineId + "/payments", {
      method: "POST", body: JSON.stringify({ amount, method: "CASH" })
    });
    showToast("Payment recorded. Fine status: " + result.status +
      ", balance due: " + result.balanceDue + " BDT.");
    await refreshCirculation();
    await loadFines();
  } catch (error) { setText($("circulation-message"), "Payment failed: " + error.message); }
  });
}

async function waiveReturnedFine(fineId, button) {
  return withBusyButton(button, async () => {
  const reason = window.prompt("Reason for waiving this fine (required):");
  if (!reason || !reason.trim()) {
    setText($("circulation-message"), "Waiver cancelled: a reason is required.");
    return;
  }
  try {
    const result = await api("/fines/" + fineId + "/waive", {
      method: "POST", body: JSON.stringify({ reason: reason.trim() })
    });
    showToast("Fine waived. Status: " + (result.fineStatus || result.status) + ".");
    await refreshCirculation();
    await loadFines();
  } catch (error) { setText($("circulation-message"), "Waiver failed: " + error.message); }
  });
}

async function viewReport() {
  if (!$("report-type").options.length) await loadReportTypes();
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
    setText($("circulation-message"), "");
  } catch (error) {
    /* Never leave the previous report on screen under a new selection. */
    $("report-head").replaceChildren();
    fillRows("report-body", [], row => row);
    setTableEmpty("report-body", "report-empty", true, "Report failed: " + error.message);
    setText($("circulation-message"), "Report failed: " + error.message);
  }
}

async function downloadReport() {
  const type = $("report-type").value;
  if (!type) return;
  try {
    downloadBlob(await apiBlob("/reports/" + type + "/export"), type + ".csv");
  } catch (error) { setText($("circulation-message"), "Download failed: " + error.message); }
}

export function initCirculation() {
  initRejectDialog();
  /* Reports start un-queried; Member fines loads every fine on
     refresh, so only its loading line shows until data arrives. */
  $("desk-fines-body").closest(".table-scroll").hidden = true;
  $("report-body").closest(".table-scroll").hidden = true;
  $("issue-form").addEventListener("submit", event => { event.preventDefault(); withBusy(event.currentTarget, () => deskIssue(event)); });
  $("tracking-search")?.addEventListener("input", renderTracking);
  $("tracking-filter")?.addEventListener("change", renderTracking);
  $("fine-lookup-form").addEventListener("submit", event => { event.preventDefault(); withBusy(event.currentTarget, () => fineLookup(event)); });
  /* Live filter as staff type; clearing the box shows every fine. */
  $("fine-search")?.addEventListener("input", renderFines);
  $("fine-clear-search")?.addEventListener("click", () => {
    const input = $("fine-search");
    if (input) input.value = "";
    renderFines();
  });
  window.addEventListener("hashchange", () => {
    if (!isStaff()) return;
    if (window.location.hash === "#/reports" || window.location.hash === "#/studentreports") loadReportTypes();
    /* The desk queue must be fresh when staff open it: a student may
       have sent a borrow request after the admin signed in, and the
       queue previously only loaded on login - so new requests never
       appeared until a full reload/relogin. */
    if (["#/circulation", "#/fines", "#/reports", "#/studentreports"]
        .includes(window.location.hash)) refreshCirculation();
  });
  $("report-view").addEventListener("click", viewReport);
  $("report-download").addEventListener("click", downloadReport);
}

export { refreshCirculation };
