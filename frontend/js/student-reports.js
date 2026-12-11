/* One Reports flow: members submit text and/or a DOC/PDF/TXT attachment
   from their panel; staff receive them in the admin Reports inbox and
   mark them read or solved. Library summaries sit below the inbox. */
import { api, apiBlob, apiUpload } from "./api.js";
import { state, isStaff } from "./state.js";
import { $, actionButton, el, setText, textRow, withBusy } from "./ui.js";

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
    : status === "READ" ? "read" : "not-solved";
  return el("span", "report-status report-status-" + kind, statusLabel(status));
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

export async function refreshMyReports() {
  if (!state.me || isStaff()) return;
  try {
    const reports = await api("/reports/student/my");
    const body = $("my-reports-body");
    body.replaceChildren();
    $("my-reports-empty").hidden = reports.length > 0;
    body.closest(".table-scroll").hidden = reports.length === 0;
    reports.forEach(report => {
      const row = textRow([report.subject, formatWhen(report.createdAt)]);
      const status = el("td");
      status.append(statusBadge(report.status));
      row.append(attachmentCell(report), status);
      body.append(row);
    });
  } catch (error) {
    setText($("student-report-message"),
      "Could not load your reports: " + error.message
      + " If this keeps happening, the library team may need to finish "
      + "setting up reports on the server.");
  }
}

function statusLabel(status) {
  if (status === "RESOLVED") return "Solved";
  if (status === "READ") return "Read";
  return "Not solved";
}

export async function refreshStudentReports() {
  if (!state.me || !isStaff()) return;
  const filter = $("student-reports-filter").value;
  try {
    const all = await api("/reports/student");
    const count = status => all.filter(report => report.status === status).length;
    setText($("student-reports-counts"),
      count("NEW") + " not solved · " + count("READ") + " read · "
      + count("RESOLVED") + " solved");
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
      row.append(from,
        el("td", "report-subject", report.subject),
        reportBodyCell(report),
        attachmentCell(report),
        el("td", "report-submitted", formatWhen(report.createdAt)),
        status);
      const actions = el("td", "report-actions");
      if (report.status !== "READ") {
        actions.append(actionButton("Mark read", () => setStatus(report.id, "READ")));
      }
      if (report.status !== "RESOLVED") {
        actions.append(actionButton("Mark solved", () => setStatus(report.id, "RESOLVED")));
      }
      if (report.status !== "NEW") {
        actions.append(actionButton("Mark not solved", () => setStatus(report.id, "NEW")));
      }
      row.append(actions);
      body.append(row);
    });
    setText($("student-reports-message"), "");
  } catch (error) {
    setText($("student-reports-message"), "Could not load reports: " + error.message);
  }
}

async function setStatus(id, status) {
  try {
    await api("/reports/student/" + id + "/status",
      { method: "PATCH", body: JSON.stringify({ status }) });
    await refreshStudentReports();
  } catch (error) {
    setText($("student-reports-message"), error.message);
  }
}

export function initStudentReports() {
  const form = $("student-report-form");
  form.addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(form);
    const file = data.get("file");
    if ((!data.get("body") || !String(data.get("body")).trim())
        && (!file || !file.size)) {
      setText($("student-report-message"),
        "Write your report or attach a file (PDF, DOC, DOCX or TXT).");
      return;
    }
    if (file && file.size > 5 * 1024 * 1024) {
      setText($("student-report-message"), "Attachment must be at most 5 MB.");
      return;
    }
    if (!file || !file.size) data.delete("file");
    withBusy(form, async () => {
      try {
        await apiUpload("/reports/student", data);
        form.reset();
        setText($("student-report-message"),
          "Report submitted. The library team will review it.");
        await refreshMyReports();
      } catch (error) {
        setText($("student-report-message"),
          "Report could not be submitted: " + error.message
          + (error.status >= 500
            ? " The server could not save it — please tell the library team."
            : ""));
      }
    });
  });
  $("student-reports-filter").addEventListener("change", refreshStudentReports);
  $("student-reports-refresh").addEventListener("click", refreshStudentReports);
}

export async function refreshStudentReportViews() {
  await Promise.allSettled([refreshMyReports(), refreshStudentReports()]);
}
