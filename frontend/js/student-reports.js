/* One Reports flow: members submit text and/or a DOC/PDF/TXT attachment
   from their panel; staff receive them in the admin Reports inbox and
   mark them resolved. Library summaries sit below the inbox. */
import { api, apiBlob, apiUpload } from "./api.js";
import { state, isStaff } from "./state.js";
import { $, actionButton, el, orDash, setText, textRow, withBusy } from "./ui.js";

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
  const cell = el("td");
  if (report.hasAttachment) {
    cell.append(actionButton(report.attachmentFilename || "Download",
      () => downloadAttachment(report).catch(error =>
        setText($("student-reports-message"), error.message))));
  } else {
    cell.textContent = "–";
  }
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
      row.append(attachmentCell(report), el("td", null, statusLabel(report.status)));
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
  if (status === "RESOLVED") return "Resolved";
  if (status === "READ") return "Unresolved (read)";
  return "Unresolved (new)";
}

export async function refreshStudentReports() {
  if (!state.me || !isStaff()) return;
  const filter = $("student-reports-filter").value;
  try {
    const all = await api("/reports/student");
    const unresolved = all.filter(report => report.status !== "RESOLVED");
    const resolved = all.filter(report => report.status === "RESOLVED");
    setText($("student-reports-counts"),
      unresolved.length + " unresolved · " + resolved.length + " resolved");
    const reports = filter === "UNRESOLVED" ? unresolved
      : filter === "RESOLVED" ? resolved
      : filter ? all.filter(report => report.status === filter)
      : all;
    const body = $("student-reports-body");
    body.replaceChildren();
    $("student-reports-empty").hidden = reports.length > 0;
    body.closest(".table-scroll").hidden = reports.length === 0;
    reports.forEach(report => {
      const row = textRow([
        (report.reporterName || "") + " (" + (report.reporterEmail || "") + ")",
        report.subject,
        orDash(report.body)
      ]);
      row.append(attachmentCell(report),
        el("td", null, formatWhen(report.createdAt)),
        el("td", null, statusLabel(report.status)));
      const actions = el("td");
      if (report.status === "NEW") {
        actions.append(actionButton("Mark read", () => setStatus(report.id, "READ")));
      }
      if (report.status !== "RESOLVED") {
        actions.append(actionButton("Resolve", () => setStatus(report.id, "RESOLVED")));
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
