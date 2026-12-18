/* One Problem Report flow: members submit a problem or suggestion with
   an optional category and/or DOC/PDF/TXT attachment; staff receive them
   in the admin Problem Reports inbox and mark them read, solved or
   rejected with a reason. Library summaries sit below the inbox. */
import { api, apiBlob, apiUpload } from "./api.js?v=20261218-refreshswr";
import { state, isStaff } from "./state.js";
import { $, actionButton, closeDialog, confirmAction, el, openDialog, setText, showAutoRejectPopup, showToast, textRow, withBusy } from "./ui.js";

export const PROBLEM_CATEGORY_LABELS = {
  BORROWING: "Borrowing", RETURN: "Return", RESERVATION: "Reservation",
  FINE_PAYMENT: "Fine / payment", CATALOGUE_ERROR: "Catalogue errors",
  MISSING_UNAVAILABLE_BOOK: "Missing / unavailable books",
  ERESOURCE_ACCESS: "E-book / journal access",
  ACCOUNT_PROFILE: "Account / profile", WEBSITE_BUG: "Website bugs",
  FACILITIES_SERVICE: "Facilities / service",
  SUGGESTION: "Suggestions / feedback", OTHER: "Other"
};

function categoryLabel(report) {
  return PROBLEM_CATEGORY_LABELS[report.category] || "General";
}

function formatWhen(value) {
  if (!value) return "–";
  const date = new Date(String(value).replace(" ", "T"));
  return Number.isNaN(date.getTime()) ? String(value)
    : date.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit" });
}

async function downloadAttachment(report) {
  const blob = await apiBlob("/reports/student/" + report.id + "/attachment");
  const url = URL.createObjectURL(blob);
  const link = el("a");
  link.href = url;
  link.download = report.attachmentFilename || "attachment";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function attachmentCell(report) {
  const cell = el("td", "report-attachment");
  if (report.hasAttachment) {
    const chip = actionButton(report.attachmentFilename || "Download",
      () => downloadAttachment(report).catch(error =>
        setText($("student-reports-message"), error.message)));
    chip.classList.add("attachment-chip");
    chip.title = "Download attachment";
    cell.append(chip);
  } else {
    cell.textContent = "–";
  }
  return cell;
}

function statusBadge(status) {
  const kind = status === "RESOLVED" ? "solved"
    : status === "READ" ? "read"
    : status === "REJECTED" ? "rejected" : "not-solved";
  return el("span", "report-status report-status-" + kind, statusLabel(status));
}

function rejectionCell(report) {
  const wrap = el("span", "report-rejection");
  if (report.rejectionReason) {
    wrap.append(el("span", "req-reason-inline", report.rejectionReason));
  }
  if (report.rejectionMessage
      && report.rejectionMessage !== report.rejectionReason) {
    /* Long message collapsed: the full text in the narrow status
       column made rows hugely tall. Reason + date stay visible. */
    const details = el("details", "rejection-details");
    details.append(el("summary", null, "Rejection message"),
      el("p", null, report.rejectionMessage));
    wrap.append(details);
  }
  if (report.rejectedAt) {
    wrap.append(el("span", "req-reason-inline",
      "Rejected " + formatWhen(report.rejectedAt)));
  }
  return wrap;
}

function reportBodyCell(report) {
  const cell = el("td", "report-body");
  const body = (report.body || "").trim();
  if (!body) {
    cell.textContent = "–";
    return cell;
  }
  if (body.length <= 120) {
    cell.textContent = body;
    return cell;
  }
  const details = el("details", "report-body-details");
  const summary = el("summary", null, body.slice(0, 117).trimEnd() + "…");
  summary.title = "Show full report";
  details.append(summary, el("p", null, body));
  cell.append(details);
  return cell;
}

const REPORTS_CACHE_KEY = "limsReportsCache";
/* localStorage, not sessionStorage: the cache must survive a refresh
   even when the tab/session was restored, or the first paint after
   reload has no rows to show while the backend wakes (15-45s). */
function cacheReports(kind, reports) {
  try { window.localStorage.setItem(REPORTS_CACHE_KEY + ":" + kind + ":"
    + state.me.email, JSON.stringify(reports)); } catch (_) {}
}
function cachedReports(kind, email = state.me?.email) {
  if (!email) return null;
  try {
    const value = JSON.parse(window.localStorage.getItem(
      REPORTS_CACHE_KEY + ":" + kind + ":" + email) || "null");
    return Array.isArray(value) ? value : null;
  } catch (_) { return null; }
}
/* The server list is authoritative: a successful fetch replaces the
   cache wholesale (cacheReports above), so a row deleted directly in
   the DB disappears from UI + cache instead of being merged back in.
   Bell entries pointing at reports the server no longer returns are
   purged from the notification cache the same way. Only call this
   with an unfiltered full list. */
function purgeNotifyCacheForReports(reports) {
  if (!state.me?.email) return;
  const live = new Set(reports.map(report => String(report.id)));
  try {
    const key = "limsNotifyCache:" + state.me.email;
    const cached = JSON.parse(window.localStorage.getItem(key) || "null");
    if (!Array.isArray(cached)) return;
    const kept = cached.filter(item => {
      const match = /^(?:rep|myreport)-(-?\d+)(?:-|$)/.exec(item?.id || "");
      return !match || live.has(match[1]);
    });
    if (kept.length !== cached.length) {
      window.localStorage.setItem(key, JSON.stringify(kept));
    }
  } catch (_) { /* storage unavailable */ }
}
/* Paint cached rows (or skeleton) synchronously at init, before
   /auth/me resolves: waiting for auth:changed left the Problem
   Report content blank for the whole cold-start (>100s observed). */
export function paintCachedReports() {
  let email = state.me?.email;
  if (!email) {
    try { email = JSON.parse(window.localStorage.getItem("limsMe")
      || window.sessionStorage.getItem("limsMe") || "null")?.email; } catch (_) {}
  }
  const my = cachedReports("my", email);
  if (my) renderMyReports(my);
  else skeletonRows("my-reports-body", 5);
  const admin = cachedReports("admin", email);
  if (admin) {
    renderStudentReports(admin, "");
    setText($("student-reports-message"), "Updating…");
  } else skeletonRows("student-reports-body", 8);
}
function skeletonRows(bodyId, columns) {
  const body = $(bodyId);
  if (!body || body.children.length) return;
  body.closest(".table-scroll").hidden = false;
  body.closest(".table-scroll")?.setAttribute("aria-busy", "true");
  for (let i = 0; i < 4; i++) {
    const row = el("tr", "skeleton-row");
    row.setAttribute("aria-hidden", "true");
    for (let c = 0; c < columns; c++) {
      const cell = el("td");
      cell.append(el("span", "skeleton-bar"));
      row.append(cell);
    }
    body.append(row);
  }
}

function renderMyReports(reports) {
    const body = $("my-reports-body");
    body.replaceChildren();
    $("my-reports-empty").hidden = reports.length > 0;
    body.closest(".table-scroll").hidden = reports.length === 0;
    reports.forEach(report => {
      const row = el("tr");
      row.append(subjectCell(report), el("td", null, categoryLabel(report)), el("td", null, formatWhen(report.createdAt)));
      const status = el("td");
      status.append(statusBadge(report.status));
      if (report.status === "REJECTED") status.append(rejectionCell(report));
      row.append(attachmentCell(report), status);
      body.append(row);
    });
    body.closest(".table-scroll")?.removeAttribute("aria-busy");
}

let myReportsInFlight = null;

export function refreshMyReports() {
  if (!state.me || isStaff()) return Promise.resolve();
  /* Dedupe concurrent refreshes (route-first + idle refreshAll, auth
     change): duplicate fetches raced on a cold backend and a
     successful response could be discarded in favour of a later
     failing one, leaving deleted rows painted from cache. */
  if (myReportsInFlight) return myReportsInFlight;
  myReportsInFlight = loadMyReports()
    .finally(() => { myReportsInFlight = null; });
  return myReportsInFlight;
}

async function loadMyReports() {
  const cached = cachedReports("my");
  if (cached) renderMyReports(cached);
  else skeletonRows("my-reports-body", 5);
  try {
    const reports = await api("/reports/student/my", { timeoutMs: 60000 });
    /* Server list replaces cache + UI wholesale: rows absent from
       the server (deleted) must not survive from cache. */
    cacheReports("my", reports);
    purgeNotifyCacheForReports(reports);
    renderMyReports(reports);
  } catch (error) {
    if (cached) {
      setText($("student-report-message"),
        "Showing saved problem reports — could not update yet: "
        + error.message);
      return;
    }
    setText($("student-report-message"),
      "Could not load your problem reports: " + error.message
      + " If this keeps happening, the library team may need to finish "
      + "setting up reports on the server.");
  }
}

export function problemStatusLabel(status) {
  if (status === "RESOLVED") return "Resolved";
  if (status === "READ") return "Under Review";
  if (status === "REJECTED") return "Rejected";
  return "Submitted";
}
const statusLabel = problemStatusLabel;

function subjectCell(report) {
  const cell = el("td", "report-subject", report.subject || "–");
  if (report.historical) {
    cell.append(el("span", "req-reason-inline",
      "Historical library issue #" + report.historicalRequestId));
  }
  return cell;
}

let studentReportsSeq = 0;
let studentReportsInFlight = null;

export function refreshStudentReports() {
  if (!state.me || !isStaff()) return Promise.resolve();
  const filter = $("student-reports-filter").value;
  const category = $("student-reports-category")?.value || "";
  const q = $("student-reports-search")?.value.trim() || "";
  const key = filter + "|" + category + "|" + q;
  /* Dedupe identical concurrent refreshes: refreshAll fires this
     route-first and again on idle; the seq guard then discarded the
     first (successful) response, and if the duplicate fetch failed
     or timed out on a cold backend the stale cached rows — including
     reports already deleted in the DB — stayed painted. Sharing one
     in-flight fetch makes the first success authoritative. */
  if (studentReportsInFlight?.key === key) {
    return studentReportsInFlight.promise;
  }
  const promise = loadStudentReports(filter, category, q)
    .finally(() => {
      if (studentReportsInFlight?.promise === promise) {
        studentReportsInFlight = null;
      }
    });
  studentReportsInFlight = { key, promise };
  return promise;
}

async function loadStudentReports(filter, category, q) {
  const seq = ++studentReportsSeq;
  /* Show loading immediately and drop stale responses: filters used
     to leave old rows up with no indicator while requests raced. */
  /* Instant paint on refresh: last known rows, or skeleton rows —
     never a blank table for the 10-30s the fetch can take. */
  const cachedAll = (!filter && !category && !q) ? cachedReports("admin") : null;
  if (cachedAll) renderStudentReports(cachedAll, filter);
  else if (!$("student-reports-body")?.children.length) skeletonRows("student-reports-body", 8);
  setText($("student-reports-message"), cachedAll ? "Updating…" : "Loading problem reports…");
  $("student-reports-body")?.closest(".table-scroll")
    ?.setAttribute("aria-busy", "true");
    try {
    const params = new URLSearchParams();
    if (category) params.set("category", category);
    if (q) params.set("q", q);
    const all = await api("/reports/student"
      + (params.size ? "?" + params : ""), { timeoutMs: 60000 });
    if (seq !== studentReportsSeq) return;
    /* Server list is authoritative and replaces cache + UI
       wholesale (no merge): a report deleted in the DB is absent
       here, so it disappears instead of surviving from cache. */
    if (!category && !q) {
      cacheReports("admin", all);
      purgeNotifyCacheForReports(all);
    }
    renderStudentReports(all, filter);
    setText($("student-reports-message"), "");
  } catch (error) {
    if (seq !== studentReportsSeq) return;
    $("student-reports-body")?.closest(".table-scroll")
      ?.removeAttribute("aria-busy");
    if (cachedAll) {
      /* Keep cached rows only until a fetch succeeds, and say so —
         silently keeping them looked like deleted reports returning. */
      setText($("student-reports-message"),
        "Showing saved problem reports — could not update yet: "
        + error.message);
    } else { $("student-reports-body")?.replaceChildren();
      setText($("student-reports-message"), "Could not load problem reports: " + error.message); }
  }
}

function renderStudentReports(all, filter) {
    const count = status => all.filter(report => report.status === status).length;
    setText($("student-reports-counts"),
      count("NEW") + " submitted · " + count("READ") + " under review · "
      + count("RESOLVED") + " resolved · " + count("REJECTED") + " rejected");
    const reports = filter ? all.filter(report => report.status === filter) : all;
    const body = $("student-reports-body");
    body.replaceChildren();
    $("student-reports-empty").hidden = reports.length > 0;
    body.closest(".table-scroll").hidden = reports.length === 0;
    reports.forEach(report => {
      const row = el("tr");
      const from = el("td", "report-from");
      from.append(el("strong", null, report.reporterName || "–"),
        el("span", "report-from-email", report.reporterEmail || ""));
      const status = el("td");
      status.append(statusBadge(report.status));
      if (report.status === "REJECTED") status.append(rejectionCell(report));
      row.append(from,
        subjectCell(report),
        el("td", "report-category", categoryLabel(report)),
        reportBodyCell(report),
        attachmentCell(report),
        el("td", "report-submitted", formatWhen(report.createdAt)),
        status);
      const actions = el("td", "report-actions");
      if (report.status === "NEW" || report.status === "READ") {
        if (report.status !== "READ" && !report.historical) {
          actions.append(actionButton("Mark under review", event => setStatus(report.id, "READ", event.currentTarget)));
        }
        actions.append(actionButton("Resolve", event => setStatus(report.id, "RESOLVED", event.currentTarget)));
        const reject = actionButton("Reject", () => openReportRejectDialog(report));
        reject.classList.add("btn-danger");
        actions.append(reject);
      }
      if (report.status !== "NEW") {
        actions.append(actionButton("Reopen", event => setStatus(report.id, "NEW", event.currentTarget)));
      }
      const deleteButton = actionButton("Delete",
        event => deleteReport(report, event.currentTarget));
      deleteButton.classList.add("btn-danger");
      actions.append(deleteButton);
      row.append(actions);
      body.append(row);
    });
    body.closest(".table-scroll")?.removeAttribute("aria-busy");
}

function reportRejectionTemplate(reason, report) {
  const name = report?.reporterName || "there";
  const subject = report?.subject || "your report";
  const opening = "Dear " + name + ", your report \"" + subject
    + "\" could not be accepted";
  const body = {
    "Invalid/incomplete information": " because the information provided is invalid or incomplete. Please submit a new report with full details.",
    "Duplicate report": " because a similar report is already being reviewed. Please wait for the earlier report to be resolved.",
    "Outside library scope": " because it is outside the scope of the library service. Please contact the library desk if you need guidance.",
    "Already resolved": " because this issue has already been resolved. Please submit a new report if the problem happens again.",
    "Other": ". Please contact the library desk for more information."
  }[reason] || ".";
  return opening + body + " Thank you for using the IIUC Library.";
}

let reportRejectTarget = null;
let reportRejectDirty = false;
let reportRejectAiSeq = 0;

function syncReportRejectConfirm() {
  const ready = $("report-reject-reason")?.value
    && $("report-reject-message")?.value.trim();
  if ($("report-reject-confirm")) {
    $("report-reject-confirm").disabled = !ready;
  }
}

function openReportRejectDialog(report) {
  reportRejectTarget = report;
  reportRejectDirty = false;
  reportRejectAiSeq++;
  setText($("report-reject-summary"),
    (report.reporterName || "Student") + " · " + (report.subject || "Report"));
  $("report-reject-reason").value = "";
  $("report-reject-message").value = "";
  setText($("report-reject-ai-status"), "");
  setText($("report-reject-error"), "");
  $("report-reject-ai-regenerate").disabled = true;
  syncReportRejectConfirm();
  openDialog($("report-reject-dialog"));
  $("report-reject-reason").focus();
}

async function loadReportRejectAiSuggestion(force) {
  const reason = $("report-reject-reason")?.value;
  if (!reason || !reportRejectTarget) return;
  const seq = ++reportRejectAiSeq;
  const target = reportRejectTarget;
  $("report-reject-ai-regenerate").disabled = true;
  setText($("report-reject-ai-status"), "AI suggestion loading\u2026");
  try {
    const result = await api(
      "/reports/student/" + target.id + "/rejection-message-suggestion", {
        method: "POST", body: JSON.stringify({ reason }) });
    if (seq !== reportRejectAiSeq || reportRejectTarget !== target) return;
    if (result?.message && (force || !reportRejectDirty)) {
      $("report-reject-message").value = result.message;
      reportRejectDirty = false;
      setText($("report-reject-ai-status"), result.source === "AI"
        ? "AI suggestion \u2014 you can edit it before confirming."
        : "Template message \u2014 AI unavailable right now. You can edit it.");
    } else {
      setText($("report-reject-ai-status"),
        "AI suggestion ready \u2014 your edited message was kept.");
    }
  } catch (_) {
    if (seq !== reportRejectAiSeq || reportRejectTarget !== target) return;
    setText($("report-reject-ai-status"),
      "AI unavailable \u2014 template message kept. You can edit it.");
  } finally {
    if (seq === reportRejectAiSeq && reportRejectTarget === target) {
      $("report-reject-ai-regenerate").disabled =
        !$("report-reject-reason")?.value;
    }
    syncReportRejectConfirm();
  }
}

function initReportRejectDialog() {
  const dialog = $("report-reject-dialog");
  if (!dialog || dialog.dataset.wired) return;
  dialog.dataset.wired = "1";
  $("report-reject-reason").addEventListener("change", () => {
    const reason = $("report-reject-reason").value;
    if (reason && reportRejectTarget) {
      $("report-reject-message").value =
        reportRejectionTemplate(reason, reportRejectTarget);
      reportRejectDirty = false;
      loadReportRejectAiSuggestion(false);
    }
    syncReportRejectConfirm();
  });
  $("report-reject-message").addEventListener("input", () => {
    reportRejectDirty = true;
    syncReportRejectConfirm();
  });
  $("report-reject-ai-regenerate").addEventListener("click",
    () => loadReportRejectAiSuggestion(true));
  const close = () => {
    reportRejectTarget = null;
    reportRejectAiSeq++;
    closeDialog(dialog);
  };
  $("report-reject-cancel").addEventListener("click", close);
  dialog.addEventListener("cancel", () => {
    reportRejectTarget = null;
    reportRejectAiSeq++;
  });
  $("report-reject-confirm").addEventListener("click", async event => {
    if (!reportRejectTarget) return;
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await api("/reports/student/" + reportRejectTarget.id + "/reject", {
        method: "POST",
        body: JSON.stringify({
          reason: $("report-reject-reason").value,
          message: $("report-reject-message").value.trim()
        })
      });
      close();
      await refreshStudentReports();
    } catch (error) {
      setText($("report-reject-error"), "Rejection failed: " + error.message);
      syncReportRejectConfirm();
    }
  });
}

/* Drop the deleted row from every local cache that could resurrect
   it on the next paint: the reports lists and the notification bell. */
function purgeDeletedReport(id) {
  const email = state.me?.email;
  if (!email) return;
  for (const kind of ["admin", "my"]) {
    const cached = cachedReports(kind, email);
    if (cached) cacheReports(kind,
      cached.filter(report => Number(report.id) !== Number(id)));
  }
  try {
    const key = "limsNotifyCache:" + email;
    const items = JSON.parse(window.localStorage.getItem(key) || "null");
    if (Array.isArray(items)) {
      window.localStorage.setItem(key, JSON.stringify(items.filter(item =>
        item.id !== "rep-" + id
        && !String(item.id).startsWith("myreport-" + id + "-"))));
    }
  } catch (_) { /* storage unavailable */ }
}

async function deleteReport(report, button) {
  const confirmed = await confirmAction(
    "Permanently delete the problem report \"" + (report.subject || "Report")
    + "\" from " + (report.reporterName || "this member")
    + "? This cannot be undone.");
  if (!confirmed) return;
  const label = button?.textContent;
  if (button) { button.disabled = true; button.textContent = "Deleting\u2026"; }
  try {
    await api("/reports/student/" + report.id, { method: "DELETE" });
    purgeDeletedReport(report.id);
    showToast("Problem report deleted.");
    await refreshStudentReports();
  } catch (error) {
    if (button) { button.disabled = false; button.textContent = label; }
    setText($("student-reports-message"),
      "Could not delete report: " + error.message);
    showToast("Could not delete report: " + error.message);
  }
}

async function setStatus(id, status, button) {
  /* Reopen looked dead: no busy state, and a failure only wrote to
     a message line that the next refresh overwrote. Show progress,
     confirm with a toast, and keep failures visible. */
  const label = button?.textContent;
  if (button) { button.disabled = true; button.textContent = "Working\u2026"; }
  try {
    await api("/reports/student/" + id + "/status",
      { method: "PATCH", body: JSON.stringify({ status }) });
    showToast(status === "NEW" ? "Report reopened (Submitted)."
      : status === "RESOLVED" ? "Report resolved."
      : "Report marked under review.");
    await refreshStudentReports();
  } catch (error) {
    if (button) { button.disabled = false; button.textContent = label; }
    setText($("student-reports-message"),
      "Could not update report: " + error.message);
    showToast("Could not update report: " + error.message);
  }
}

export function initStudentReports() {
  paintCachedReports();
  const form = $("student-report-form");
  form.addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(form);
    const file = data.get("file");
    if ((!data.get("body") || !String(data.get("body")).trim())
        && (!file || !file.size)) {
      setText($("student-report-message"),
        "Write a description or attach a file (PDF, DOC, DOCX or TXT).");
      return;
    }
    if (file && file.size > 5 * 1024 * 1024) {
      setText($("student-report-message"), "Attachment must be at most 5 MB.");
      return;
    }
    if (!file || !file.size) data.delete("file");
    /* Set category explicitly from the select: relying on FormData
       alone saved General even when e.g. Website bugs was chosen. */
    const category = form.elements.category?.value || "";
    if (category) data.set("category", category);
    else data.delete("category");
    withBusy(form, async () => {
      try {
        const created = await apiUpload("/reports/student", data);
        form.reset();
        const autoRejected = created?.status === "REJECTED"
          && created?.rejectionReason === "Community Guidelines";
        setText($("student-report-message"), autoRejected
          ? (created.rejectionMessage || "Report automatically rejected.")
          : "Problem report submitted. The library team will review it.");
        /* Do not await the list refresh inside withBusy: a slow
           refresh kept the submit button disabled (stuck). */
        refreshMyReports().catch(() => {});
        if (autoRejected) {
          showAutoRejectPopup(created.rejectionMessage,
            "Problem report #" + created.id + " was saved as Rejected. "
              + "You can see it in My problem reports below.");
        }
      } catch (error) {
        setText($("student-report-message"),
          "Problem report could not be submitted: " + error.message
          + (error.status >= 500
            ? " The server could not save it — please tell the library team."
            : ""));
      }
    });
  });
  initReportRejectDialog();
  $("student-reports-filter").addEventListener("change", refreshStudentReports);
  $("student-reports-category")?.addEventListener("change", refreshStudentReports);
  $("student-reports-search")?.addEventListener("input", () => {
    clearTimeout(initStudentReports._timer);
    initStudentReports._timer = setTimeout(refreshStudentReports, 400);
  });
  $("student-reports-refresh").addEventListener("click", refreshStudentReports);
}

export async function refreshStudentReportViews() {
  await Promise.allSettled([refreshMyReports(), refreshStudentReports()]);
}
