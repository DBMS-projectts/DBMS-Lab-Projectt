/* Staged Excel/CSV import: preview -> (error report) -> confirm or discard. */
import { api, apiBlob, apiUpload } from "../api.js?v=20261218-refreshswr";
import { $, actionButton, downloadBlob, el, orDash, textRow, withBusy } from "../ui.js";
import { patronChanged, showPatronMessage } from "./shared.js";

let previewBatchId = null;

function headRow(labels) {
  const row = document.createElement("tr");
  labels.forEach(label => { const th = el("th", null, label); th.scope = "col"; row.append(th); });
  return row;
}

function tableOf(labels, rows) {
  const wrap = el("div", "table-scroll");
  const table = el("table", "data-table");
  const head = el("thead");
  head.append(headRow(labels));
  const body = el("tbody");
  rows.forEach(values => body.append(textRow(values)));
  table.append(head, body);
  wrap.append(table);
  return wrap;
}

function renderPreview(preview) {
  previewBatchId = preview.batchId;
  const box = $("import-preview");
  box.replaceChildren();
  box.hidden = false;
  box.append(el("p", null, "File: " + preview.fileName + " · Total rows: " + preview.totalRows
    + " · Valid: " + preview.validRows + " · Duplicates: " + preview.duplicateRows
    + " · Skipped: " + preview.skippedRows));
  if (preview.unmappedColumns?.length) {
    box.append(el("p", "message", "Columns not used: " + preview.unmappedColumns.join(", ")));
  }
  if (preview.previewRows.length) {
    box.append(el("h3", null, "Valid rows (first " + preview.previewRows.length + ")"),
      tableOf(["Row", "Student ID", "Name", "Dept", "Session", "Email"],
        preview.previewRows.map(r => [r.rowNumber, r.studentId, r.fullName, r.departmentCode,
          orDash(r.academicSession), orDash(r.email)])));
  }
  if (preview.errors.length) {
    box.append(el("h3", null, "Rejected rows"),
      tableOf(["Row", "Field", "Problem"], preview.errors.map(e => [e.rowNumber, orDash(e.field), e.message])));
  }
  const actions = el("p");
  actions.append(
    actionButton("Confirm import", confirmPreview),
    actionButton("Discard preview", discardPreview),
    actionButton("Download error report (CSV)", () => downloadErrors(previewBatchId)));
  box.append(actions);
}

async function submitPreview(event) {
  event.preventDefault();
  const fileInput = $("import-file");
  if (!fileInput.files.length) { showPatronMessage("Choose a file first."); return; }
  const formData = new FormData();
  formData.append("file", fileInput.files[0]);
  const mapping = $("import-mapping").value.trim();
  if (mapping) formData.append("mapping", mapping);
  showPatronMessage("Parsing and validating the file…");
  await withBusy(event.currentTarget, async () => {
    try {
      renderPreview(await apiUpload("/imports/students/preview", formData));
      showPatronMessage("Preview ready - nothing has been imported yet.");
    } catch (error) { showPatronMessage("Preview failed: " + error.message); }
  });
}

async function confirmPreview() {
  if (!previewBatchId) return;
  try {
    const batch = await api("/imports/students/" + previewBatchId + "/confirm", { method: "POST" });
    showPatronMessage("Imported " + batch.importedRows + " students from " + batch.fileName + ".");
    $("import-preview").hidden = true;
    previewBatchId = null;
    patronChanged({ students: "first", analytics: true, departments: true, history: true });
  } catch (error) { showPatronMessage("Confirm failed: " + error.message); }
}

async function discardPreview() {
  if (!previewBatchId) return;
  try {
    await api("/imports/students/" + previewBatchId + "/discard", { method: "POST" });
    showPatronMessage("Preview discarded - nothing was imported.");
    $("import-preview").hidden = true;
    previewBatchId = null;
    patronChanged({ history: true });
  } catch (error) { showPatronMessage("Discard failed: " + error.message); }
}

async function downloadErrors(batchId) {
  try {
    downloadBlob(await apiBlob("/imports/students/batches/" + batchId + "/errors.csv"), "import-" + batchId + "-errors.csv");
  } catch (error) { showPatronMessage("Error report failed: " + error.message); }
}

export async function loadImportHistory() {
  try {
    const rows = await api("/imports/students/batches");
    const body = $("import-history-body");
    body.replaceChildren();
    rows.forEach(batch => {
      const row = textRow([batch.fileName, batch.fileType, batch.status, batch.totalRows, batch.validRows,
        batch.importedRows, batch.skippedRows, batch.duplicateRows, orDash(batch.uploadedBy),
        String(batch.createdAt || "").replace("T", " ").slice(0, 16)]);
      const actions = el("td");
      if (batch.skippedRows > 0) actions.append(actionButton("Errors CSV", () => downloadErrors(batch.id)));
      row.append(actions);
      body.append(row);
    });
    /* Empty state: hide the table, show the one-line message instead. */
    body.closest(".table-scroll").hidden = rows.length === 0;
    $("import-history-empty").hidden = rows.length !== 0;
  } catch (error) { showPatronMessage("Import history failed: " + error.message); }
}

export function initImport() {
  $("import-form").addEventListener("submit", submitPreview);
}
