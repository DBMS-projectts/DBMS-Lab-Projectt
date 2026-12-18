/* Student directory: filter, sort, paginate, add/edit. Row actions that belong to
   linking are announced as events and handled in linking.js. */
import { api } from "../api.js?v=20261218-refreshswr";
import { emit, on } from "../events.js";
import { $, actionButton, confirmAction, el, fillSelect, orDash, scrollToNode, setText, textRow, withBusy } from "../ui.js";
import { patronChanged, showPatronMessage } from "./shared.js";

const PAGE_SIZE = 10;
let editingId = null;
let editingStudentId = null;
let pageNumber = 0;
let totalPages = 0;
let sort = "studentId,asc";

export function currentStudentPage() { return pageNumber; }

function resetForm() {
  editingId = null;
  editingStudentId = null;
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
        student.enrollmentStatus, ""]);
      /* MEMBER cell: member name first, number/type/status as a muted
         second line — a bare "Member #6" told the admin nothing. */
      const memberCell = row.children[8];
      if (student.memberId) {
        memberCell.append(el("div", null, student.memberName || ("Member #" + student.memberId)));
        const meta = ["#" + student.memberId, student.memberType, student.memberStatus]
          .filter(Boolean).join(" · ");
        const metaLine = el("div", null, meta);
        metaLine.style.cssText = "color:var(--text-muted);font-size:.85em";
        memberCell.append(metaLine);
      } else {
        const none = el("span", null, "Not member");
        none.style.cssText = "color:var(--text-muted)";
        memberCell.append(none);
      }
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
  fillAdmissionFromId();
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
    showPatronMessage(/^\d+$/.test(rawId)
      ? "Could not save student: Student ID must start with the department prefix letters"
        + " (C for CSE, ET for EEE, B for BBA, EL for ELL, L for LLB), e.g. C251040."
        + " A number-only ID like " + rawId + " could belong to any department."
      : "Could not save student: Invalid student ID format: " + rawId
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

/* Admission year/session are encoded in the ID (E251042 -> 2025, Spring);
   fill them in so the mandatory fields never block a correct insert. */
function fillAdmissionFromId() {
  const f = $("student-form").elements;
  const match = /^[A-Z]{1,2}(\d{2})([13])\d{3}$/.exec(f.studentId.value.trim().toUpperCase());
  if (!match) return;
  if (!f.admissionYear.value) f.admissionYear.value = 2000 + Number(match[1]);
  if (!f.academicSession.value) f.academicSession.value = match[2] === "1" ? "Spring" : "Autumn";
}

export function initStudents() {
  $("student-filter-form").addEventListener("submit", event => { event.preventDefault(); loadStudents(0); });
  /* Live search/filter: typing or changing a filter used to do
     nothing until Search was clicked, so search looked broken. */
  const filterForm = $("student-filter-form");
  let filterTimer = null;
  const queueFilter = () => {
    clearTimeout(filterTimer);
    filterTimer = setTimeout(() => loadStudents(0), 400);
  };
  filterForm.elements.q?.addEventListener("input", queueFilter);
  filterForm.elements.batch?.addEventListener("input", queueFilter);
  filterForm.elements.session?.addEventListener("input", queueFilter);
  filterForm.elements.departmentId?.addEventListener("change", queueFilter);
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
  $("student-cancel-edit").addEventListener("click", resetForm);
  on("patron:departments-loaded", rows => {
    fillSelect($("student-filter-department"), "All departments", rows, d => d.id, d => d.code + " — " + d.name);
    fillSelect($("student-department"), "Choose department", rows, d => d.id, d => d.code + " — " + d.name);
  });
}
