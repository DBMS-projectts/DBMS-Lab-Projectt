/* Student directory: filter, sort, paginate, add/edit. Row actions that belong to
   linking are announced as events and handled in linking.js. */
import { api } from "../api.js";
import { emit, on } from "../events.js";
import { $, actionButton, confirmAction, el, fillSelect, orDash, scrollToNode, setText, textRow, withBusy } from "../ui.js";
import { patronChanged, showPatronMessage } from "./shared.js";

const PAGE_SIZE = 10;
let editingId = null;
let editingStudentId = null;
let pageNumber = 0;
let totalPages = 0;
let sort = "studentId,asc";
let departmentRows = [];
/* Prefix the admin manually chose a department for. Auto-select respects
   that choice until the ID prefix itself changes, so completing the roll
   digits never fights a manual correction (e.g. E... kept as ELL). */
let manualDepartmentPrefix = null;
let autoBatch = "";

export function currentStudentPage() { return pageNumber; }

function resetForm() {
  editingId = null;
  editingStudentId = null;
  manualDepartmentPrefix = null;
  autoBatch = "";
  setText($("student-form-title"), "Add a student record");
  $("student-cancel-edit").hidden = true;
  $("student-form").reset();
}

function updateSortIndicators() {
  const [field, direction] = sort.split(",");
  document.querySelectorAll("[data-student-sort]").forEach(button => {
    const th = button.closest("th");
    th.setAttribute("aria-sort", button.dataset.studentSort === field
      ? (direction === "asc" ? "ascending" : "descending") : "none");
  });
}

export async function loadStudents(page = 0) {
  const data = new FormData($("student-filter-form"));
  const params = new URLSearchParams({ page, size: PAGE_SIZE, sort });
  const text = key => String(data.get(key) ?? "").trim();
  if (text("q")) params.set("q", text("q"));
  if (text("departmentId")) params.set("departmentId", text("departmentId"));
  if (text("batch")) params.set("batch", text("batch"));
  if (text("session")) params.set("session", text("session"));
  try {
    const result = await api("/students?" + params);
    pageNumber = result.number;
    totalPages = result.totalPages;
    setText($("student-pager-info"), "Page " + (result.number + 1) + " of " + Math.max(result.totalPages, 1)
      + " · " + result.totalElements + " students");
    $("student-prev").disabled = result.first;
    $("student-next").disabled = result.last;
    const body = $("student-table-body");
    body.replaceChildren();
    result.content.forEach(student => {
      const row = textRow([student.studentId, student.fullName, student.departmentCode, orDash(student.batch),
        orDash(student.academicSession), orDash(student.email), orDash(student.phone),
        student.enrollmentStatus, student.memberId ? "Member #" + student.memberId : "—"]);
      const actions = el("td");
      actions.append(actionButton("Edit", () => editStudent(student)));
      actions.append(actionButton("Delete", () => deleteStudent(student)));
      if (student.memberId) {
        actions.append(actionButton("Unlink", () => emit("patron:unlink-request", student)));
      } else {
        actions.append(
          actionButton("Link member", () => emit("patron:link-request", student)),
          actionButton("Create member", () => emit("patron:create-member-request", student)));
      }
      row.append(actions);
      body.append(row);
    });
    /* Empty state: hide the table, show the one-line message instead. */
    body.closest(".table-scroll").hidden = result.content.length === 0;
    $("student-table-empty").hidden = result.content.length !== 0;
    updateSortIndicators();
  } catch (error) {
    showPatronMessage("Directory failed: " + error.message);
  }
}

async function deleteStudent(student) {
  if (!await confirmAction("Delete student record " + student.fullName
      + " (" + student.studentId + ")? This cannot be undone.")) return;
  try {
    await api("/students/" + student.id, { method: "DELETE" });
    showPatronMessage("Deleted " + student.studentId + ".");
    if (editingId === student.id) resetForm();
    patronChanged({ students: "page", analytics: true, departments: true });
  } catch (error) { showPatronMessage("Delete failed: " + error.message); }
}

function editStudent(student) {
  editingId = student.id;
  editingStudentId = student.studentId;
  setText($("student-form-title"), "Edit student " + student.studentId);
  const f = $("student-form").elements;
  f.studentId.value = student.studentId;
  f.fullName.value = student.fullName;
  f.departmentId.value = student.departmentId;
  f.batch.value = student.batch || "";
  f.academicSession.value = /autumn/i.test(student.academicSession || "") ? "Autumn"
    : /spring/i.test(student.academicSession || "") ? "Spring" : "";
  f.email.value = student.email || "";
  f.phone.value = student.phone || "";
  f.admissionYear.value = student.admissionYear || "";
  /* Keep the record's own department (an E... ID may legitimately be ELL);
     auto-select only takes over if the admin changes the ID prefix. */
  manualDepartmentPrefix = studentIdPrefix(student.studentId);
  autoBatch = "";
  fillAdmissionFromId(true);
  f.enrollmentStatus.value = student.enrollmentStatus;
  $("student-cancel-edit").hidden = false;
  scrollToNode($("student-form"));
}

async function submitStudent(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const text = key => String(data.get(key) ?? "").trim();
  /* Catch invalid values before submit with a visible message: a 20-character
     ID or a future admission year must never look like a silent failure.
     Unchanged legacy IDs on edit are exempt (backend applies the same rule). */
  const rawId = text("studentId").toUpperCase();
  if (!(editingId && rawId === String(editingStudentId || "").toUpperCase())
      && !/^[A-Z]{1,2}\d{2}[13]\d{3}$/.test(rawId)) {
    showPatronMessage("Could not save student: Invalid student ID format: " + rawId
      + " (expected department prefix + year + semester 1/3 + 3-digit roll, e.g. C251040)");
    return;
  }
  const yearText = text("admissionYear");
  const currentYear = new Date().getFullYear();
  if (yearText && (Number(yearText) < 2015 || Number(yearText) > currentYear)) {
    showPatronMessage("Could not save student: Admission year must be between 2015 and "
      + currentYear + " (future admission years are not accepted)");
    return;
  }
  const payload = {
    studentId: text("studentId").toUpperCase(),
    fullName: text("fullName"),
    departmentId: Number(data.get("departmentId")),
    batch: text("batch") || null,
    academicSession: text("academicSession") || null,
    email: text("email") || null,
    phone: text("phone") || null,
    admissionYear: text("admissionYear") ? Number(text("admissionYear")) : null,
    enrollmentStatus: data.get("enrollmentStatus") || null
  };
  await withBusy(form, async () => {
    try {
      if (editingId) {
        await api("/students/" + editingId, { method: "PUT", body: JSON.stringify(payload) });
        showPatronMessage("Student record updated.");
      } else {
        await api("/students", { method: "POST", body: JSON.stringify(payload) });
        showPatronMessage("Student record added.");
        const filter = $("student-filter-form");
        filter.reset();
        filter.elements.q.value = payload.studentId;
      }
      resetForm();
      patronChanged({ students: "first", analytics: true, departments: true });
    } catch (error) { showPatronMessage("Could not save student: " + error.message); }
  });
}

/* Student ID prefix -> department code. Longest prefix wins, so ET is EEE
   (not E), CE/CC are CE/CCE (not C=CSE) and EB/EL are EB/ELL (not E).
   Bare E is ambiguous (validator accepts it for EEE and ELL); auto-select
   chooses EEE, and the admin can still switch to ELL manually. */
const DEPARTMENT_BY_ID_PREFIX = {
  ET: "EEE", TE: "ETE", CC: "CCE", CE: "CE", EB: "EB", EL: "ELL",
  HS: "SHIS",
  C: "CSE", E: "EEE", T: "ETE", M: "CCE", V: "CE", P: "PHARM",
  B: "BBA", K: "EB", N: "ELL", A: "ALL", I: "ALL", L: "LLB",
  Q: "QSIS", D: "DIS", H: "SHIS"
};
/* Department codes as stored may use a longer spelling for a few rows. */
const DEPARTMENT_CODE_ALIASES = { PHARM: ["PHARM", "PHARMACY"], LLB: ["LLB", "LAW"] };

function studentIdPrefix(value) {
  const match = /^[A-Z]+/.exec(String(value || "").trim().toUpperCase());
  return match ? match[0] : "";
}

function departmentCodeForId(value) {
  const prefix = studentIdPrefix(value);
  /* Try the full leading letters first, then shorter prefixes, so a
     two-letter prefix always beats its one-letter head. */
  for (let length = Math.min(prefix.length, 2); length >= 1; length--) {
    const code = DEPARTMENT_BY_ID_PREFIX[prefix.slice(0, length)];
    if (code) return { prefix: prefix.slice(0, length), code };
  }
  return null;
}

/* Auto-select the department dropdown from the ID prefix (ET... -> EEE,
   C... -> CSE). Runs on every ID keystroke and again when the department
   list arrives, in case the admin typed before it loaded. */
function autoSelectDepartmentFromId() {
  const f = $("student-form").elements;
  const found = departmentCodeForId(f.studentId.value);
  if (!found) return;
  if (manualDepartmentPrefix === found.prefix) return;
  manualDepartmentPrefix = null;
  const wanted = DEPARTMENT_CODE_ALIASES[found.code] || [found.code];
  const row = departmentRows.find(d => wanted.includes(String(d.code || "").toUpperCase()));
  if (row) f.departmentId.value = row.id;
}

/* Admission year/session are encoded in the ID (E251042 -> 2025, Spring);
   fill them in so the mandatory fields never block a correct insert, and
   keep them in step when the ID changes. Batch follows the same derived
   value unless the admin typed their own. */
function fillAdmissionFromId(preserveExisting = false) {
  const f = $("student-form").elements;
  autoSelectDepartmentFromId();
  const match = /^[A-Z]{1,2}(\d{2})([13])\d{3}$/.exec(f.studentId.value.trim().toUpperCase());
  if (!match) return;
  const year = 2000 + Number(match[1]);
  const session = match[2] === "1" ? "Spring" : "Autumn";
  /* On edit, stored values win; while typing a (new) ID they follow it. */
  if (!preserveExisting || !f.admissionYear.value) f.admissionYear.value = year;
  if (!preserveExisting || !f.academicSession.value) f.academicSession.value = session;
  const found = departmentCodeForId(f.studentId.value);
  if (found && (!f.batch.value || f.batch.value === autoBatch)) {
    const selected = departmentRows.find(d => String(d.id) === String(f.departmentId.value));
    autoBatch = (selected ? selected.code : found.code) + " " + session + " " + year;
    f.batch.value = autoBatch;
  }
}

export function initStudents() {
  $("student-filter-form").addEventListener("submit", event => { event.preventDefault(); loadStudents(0); });
  $("student-prev").addEventListener("click", () => { if (pageNumber > 0) loadStudents(pageNumber - 1); });
  $("student-next").addEventListener("click", () => { if (pageNumber + 1 < totalPages) loadStudents(pageNumber + 1); });
  document.querySelectorAll("[data-student-sort]").forEach(button => {
    button.addEventListener("click", () => {
      const field = button.dataset.studentSort;
      sort = sort === field + ",asc" ? field + ",desc" : field + ",asc";
      loadStudents(0);
    });
  });
  $("student-form").elements.admissionYear.max = String(new Date().getFullYear());
  $("student-form").addEventListener("submit", submitStudent);
  $("student-form").elements.studentId.addEventListener("input", event => {
    const input = event.currentTarget;
    const start = input.selectionStart;
    input.value = input.value.toUpperCase();
    if (start !== null) input.setSelectionRange(start, start);
    fillAdmissionFromId();
  });
  $("student-department").addEventListener("change", () => {
    const found = departmentCodeForId($("student-form").elements.studentId.value);
    manualDepartmentPrefix = found ? found.prefix : "";
  });
  $("student-cancel-edit").addEventListener("click", resetForm);
  on("patron:departments-loaded", rows => {
    departmentRows = rows;
    fillSelect($("student-filter-department"), "All departments", rows, d => d.id, d => d.code + " — " + d.name);
    fillSelect($("student-department"), "Choose department", rows, d => d.id, d => d.code + " — " + d.name);
    autoSelectDepartmentFromId();
  });
}
