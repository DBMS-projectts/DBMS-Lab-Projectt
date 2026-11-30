/* Patron module (staff only): departments, the university student
   directory, staged Excel/CSV import and department analytics.
   The section stays hidden unless the signed-in user is ADMIN or
   LIBRARIAN; the API enforces the same rule server-side. A directory
   record is not a login account - members are created through the
   member API (librarian sets the password) and then linked. */
const patronSection = document.getElementById("patron");
const patronMessage = document.getElementById("patron-message");
const patronStatGrid = document.getElementById("patron-stat-grid");
const deptAnalyticsBody = document.getElementById("dept-analytics-body");
const deptForm = document.getElementById("dept-form");
const deptFormTitle = document.getElementById("dept-form-title");
const deptCancelEdit = document.getElementById("dept-cancel-edit");
const deptSearch = document.getElementById("dept-search");
const deptTableBody = document.getElementById("dept-table-body");
const studentFilterForm = document.getElementById("student-filter-form");
const studentTableBody = document.getElementById("student-table-body");
const studentPagerInfo = document.getElementById("student-pager-info");
const studentPrev = document.getElementById("student-prev");
const studentNext = document.getElementById("student-next");
const studentForm = document.getElementById("student-form");
const studentFormTitle = document.getElementById("student-form-title");
const studentCancelEdit = document.getElementById("student-cancel-edit");
const linkPanel = document.getElementById("link-panel");
const linkText = document.getElementById("link-text");
const linkMemberId = document.getElementById("link-member-id");
const linkConfirm = document.getElementById("link-confirm");
const linkCancel = document.getElementById("link-cancel");
const memberPanel = document.getElementById("member-panel");
const memberForm = document.getElementById("member-form");
const memberCancel = document.getElementById("member-cancel");
const importForm = document.getElementById("import-form");
const importPreviewBox = document.getElementById("import-preview");
const importHistoryBody = document.getElementById("import-history-body");

let patronDepartments = [];
let editingDepartmentId = null;
let editingStudentId = null;
let linkingStudent = null;
let memberForStudent = null;
let previewBatchId = null;
let studentPageNumber = 0;
let studentTotalPages = 0;
let studentSort = "studentId,asc";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
function showPatronMessage(text) { patronMessage.textContent = text; }
function orDash(value) { return value == null || value === "" ? "–" : value; }
function actionButton(label, onClick) {
  const button = el("button", "patron-action", label);
  button.type = "button";
  button.addEventListener("click", onClick);
  return button;
}

/* ---- analytics --------------------------------------------------------- */
async function loadAnalytics() {
  try {
    const data = await api("/dashboard/departments");
    patronStatGrid.replaceChildren();
    [
      [data.totalStudents, "Directory students"],
      [data.linkedStudents, "Linked to members"],
      [data.unlinkedStudents, "Not linked yet"],
      [data.activeDepartments + " / " + data.totalDepartments, "Active departments"]
    ].forEach(([value, label]) => {
      const card = el("div", "stat");
      card.append(el("strong", null, String(value)), el("span", null, label));
      patronStatGrid.append(card);
    });
    deptAnalyticsBody.replaceChildren();
    data.departments.forEach(dept => {
      const row = document.createElement("tr");
      const statusText = Object.entries(dept.byEnrollmentStatus || {})
        .map(([status, n]) => status + " " + n).join(" · ") || "–";
      [dept.code, dept.name, dept.totalStudents, dept.linkedStudents, dept.unlinkedStudents, statusText]
        .forEach(value => row.append(el("td", null, String(value))));
      deptAnalyticsBody.append(row);
    });
  } catch (error) {
    showPatronMessage("Analytics failed: " + error.message);
  }
}

/* ---- departments -------------------------------------------------------- */
function fillDepartmentSelects() {
  ["student-filter-department", "student-department"].forEach((id, index) => {
    const select = document.getElementById(id);
    const current = select.value;
    select.replaceChildren(new Option(index === 0 ? "All departments" : "Choose department", ""));
    patronDepartments.forEach(dept =>
      select.add(new Option(dept.code + " — " + dept.name, dept.id)));
    select.value = current;
  });
}
async function loadDepartments() {
  const q = deptSearch.value.trim();
  try {
    const rows = await api("/departments" + (q ? "?q=" + encodeURIComponent(q) : ""));
    if (!q) { patronDepartments = rows; fillDepartmentSelects(); }
    deptTableBody.replaceChildren();
    rows.forEach(dept => {
      const row = document.createElement("tr");
      [dept.code, dept.name, orDash(dept.description), dept.studentCount, dept.status]
        .forEach(value => row.append(el("td", null, String(value))));
      const actions = el("td");
      actions.append(
        actionButton("Edit", () => editDepartment(dept)),
        actionButton(dept.status === "ACTIVE" ? "Deactivate" : "Activate",
          () => toggleDepartment(dept)));
      row.append(actions);
      deptTableBody.append(row);
    });
  } catch (error) {
    showPatronMessage("Departments failed: " + error.message);
  }
}
function editDepartment(dept) {
  editingDepartmentId = dept.id;
  deptFormTitle.textContent = "Edit department " + dept.code;
  deptForm.elements.name.value = dept.name;
  deptForm.elements.code.value = dept.code;
  deptForm.elements.description.value = dept.description || "";
  deptCancelEdit.hidden = false;
  deptForm.scrollIntoView({ behavior: "smooth", block: "center" });
}
async function toggleDepartment(dept) {
  const action = dept.status === "ACTIVE" ? "deactivate" : "activate";
  try {
    await api("/departments/" + dept.id + "/" + action, { method: "POST" });
    showPatronMessage("Department " + dept.code + " " + action + "d.");
    await Promise.allSettled([loadDepartments(), loadAnalytics()]);
  } catch (error) { showPatronMessage("Department update failed: " + error.message); }
}
deptForm.addEventListener("submit", async event => {
  event.preventDefault();
  const data = new FormData(deptForm);
  const payload = {
    name: data.get("name").trim(),
    code: data.get("code").trim(),
    description: data.get("description").trim() || null
  };
  try {
    if (editingDepartmentId) {
      await api("/departments/" + editingDepartmentId, { method: "PUT", body: JSON.stringify(payload) });
      showPatronMessage("Department updated.");
    } else {
      await api("/departments", { method: "POST", body: JSON.stringify(payload) });
      showPatronMessage("Department created.");
    }
    editingDepartmentId = null;
    deptFormTitle.textContent = "Add a department";
    deptCancelEdit.hidden = true;
    deptForm.reset();
    await Promise.allSettled([loadDepartments(), loadAnalytics()]);
  } catch (error) { showPatronMessage("Could not save department: " + error.message); }
});
deptCancelEdit.addEventListener("click", () => {
  editingDepartmentId = null;
  deptFormTitle.textContent = "Add a department";
  deptCancelEdit.hidden = true;
  deptForm.reset();
});
deptSearch.addEventListener("input", () => loadDepartments());
document.getElementById("dept-search-form").addEventListener("submit", event => event.preventDefault());

/* ---- student directory --------------------------------------------------- */
async function loadStudents(page) {
  const data = new FormData(studentFilterForm);
  const params = new URLSearchParams({ page, size: 10, sort: studentSort });
  const q = data.get("q").trim();
  if (q) params.set("q", q);
  if (data.get("departmentId")) params.set("departmentId", data.get("departmentId"));
  if (data.get("batch").trim()) params.set("batch", data.get("batch").trim());
  if (data.get("session").trim()) params.set("session", data.get("session").trim());
  try {
    const result = await api("/students?" + params);
    studentPageNumber = result.number;
    studentTotalPages = result.totalPages;
    studentPagerInfo.textContent = "Page " + (result.number + 1) + " of "
      + Math.max(result.totalPages, 1) + " · " + result.totalElements + " students";
    studentPrev.disabled = result.first;
    studentNext.disabled = result.last;
    studentTableBody.replaceChildren();
    result.content.forEach(student => {
      const row = document.createElement("tr");
      [student.studentId, student.fullName, student.departmentCode, orDash(student.batch),
       orDash(student.academicSession), orDash(student.email), orDash(student.phone),
       student.enrollmentStatus, student.memberId ? "Member #" + student.memberId : "—"]
        .forEach(value => row.append(el("td", null, String(value))));
      const actions = el("td");
      actions.append(actionButton("Edit", () => editStudent(student)));
      if (student.memberId) {
        actions.append(actionButton("Unlink", () => unlinkStudent(student)));
      } else {
        actions.append(actionButton("Link member", () => openLinkPanel(student)));
        actions.append(actionButton("Create member", () => openMemberPanel(student)));
      }
      row.append(actions);
      studentTableBody.append(row);
    });
  } catch (error) {
    showPatronMessage("Directory failed: " + error.message);
  }
}
studentFilterForm.addEventListener("submit", event => {
  event.preventDefault();
  loadStudents(0);
});
studentPrev.addEventListener("click", () => { if (studentPageNumber > 0) loadStudents(studentPageNumber - 1); });
studentNext.addEventListener("click", () => { if (studentPageNumber + 1 < studentTotalPages) loadStudents(studentPageNumber + 1); });
document.querySelectorAll("[data-student-sort]").forEach(header => {
  header.addEventListener("click", () => {
    const field = header.getAttribute("data-student-sort");
    studentSort = studentSort === field + ",asc" ? field + ",desc" : field + ",asc";
    loadStudents(0);
  });
});
function editStudent(student) {
  editingStudentId = student.id;
  studentFormTitle.textContent = "Edit student " + student.studentId;
  const f = studentForm.elements;
  f.studentId.value = student.studentId;
  f.fullName.value = student.fullName;
  f.departmentId.value = student.departmentId;
  f.batch.value = student.batch || "";
  f.academicSession.value = student.academicSession || "";
  f.email.value = student.email || "";
  f.phone.value = student.phone || "";
  f.admissionYear.value = student.admissionYear || "";
  f.enrollmentStatus.value = student.enrollmentStatus;
  studentCancelEdit.hidden = false;
  studentForm.scrollIntoView({ behavior: "smooth", block: "center" });
}
studentForm.addEventListener("submit", async event => {
  event.preventDefault();
  const data = new FormData(studentForm);
  const payload = {
    studentId: data.get("studentId").trim(),
    fullName: data.get("fullName").trim(),
    departmentId: Number(data.get("departmentId")),
    batch: data.get("batch").trim() || null,
    academicSession: data.get("academicSession").trim() || null,
    email: data.get("email").trim() || null,
    phone: data.get("phone").trim() || null,
    admissionYear: data.get("admissionYear") ? Number(data.get("admissionYear")) : null,
    enrollmentStatus: data.get("enrollmentStatus") || null
  };
  try {
    if (editingStudentId) {
      await api("/students/" + editingStudentId, { method: "PUT", body: JSON.stringify(payload) });
      showPatronMessage("Student record updated.");
    } else {
      await api("/students", { method: "POST", body: JSON.stringify(payload) });
      showPatronMessage("Student record added.");
    }
    editingStudentId = null;
    studentFormTitle.textContent = "Add a student record";
    studentCancelEdit.hidden = true;
    studentForm.reset();
    await Promise.allSettled([loadStudents(0), loadAnalytics(), loadDepartments()]);
  } catch (error) { showPatronMessage("Could not save student: " + error.message); }
});
studentCancelEdit.addEventListener("click", () => {
  editingStudentId = null;
  studentFormTitle.textContent = "Add a student record";
  studentCancelEdit.hidden = true;
  studentForm.reset();
});

/* ---- linking -------------------------------------------------------------- */
function openLinkPanel(student) {
  linkingStudent = student;
  linkText.textContent = "Link " + student.fullName + " (" + student.studentId
    + ") to an existing member ID:";
  linkMemberId.value = "";
  linkPanel.hidden = false;
  memberPanel.hidden = true;
  linkPanel.scrollIntoView({ behavior: "smooth", block: "center" });
}
linkCancel.addEventListener("click", () => { linkPanel.hidden = true; linkingStudent = null; });
linkConfirm.addEventListener("click", async () => {
  if (!linkingStudent || !linkMemberId.value) return;
  try {
    await api("/students/" + linkingStudent.id + "/link-member", {
      method: "POST", body: JSON.stringify({ memberId: Number(linkMemberId.value) })
    });
    showPatronMessage("Linked " + linkingStudent.studentId + " to member " + linkMemberId.value + ".");
    linkPanel.hidden = true;
    linkingStudent = null;
    await Promise.allSettled([loadStudents(studentPageNumber), loadAnalytics()]);
  } catch (error) { showPatronMessage("Link failed: " + error.message); }
});
async function unlinkStudent(student) {
  if (!window.confirm("Unlink " + student.studentId + " from member " + student.memberId + "?")) return;
  try {
    await api("/students/" + student.id + "/link-member", { method: "DELETE" });
    showPatronMessage("Unlinked " + student.studentId + ".");
    await Promise.allSettled([loadStudents(studentPageNumber), loadAnalytics()]);
  } catch (error) { showPatronMessage("Unlink failed: " + error.message); }
}
function openMemberPanel(student) {
  memberForStudent = student;
  const f = memberForm.elements;
  f.fullName.value = student.fullName;
  f.email.value = student.email || "";
  f.phone.value = student.phone || "";
  f.password.value = "";
  document.getElementById("member-panel-title").textContent =
    "Create member for " + student.fullName + " (" + student.studentId + ")";
  memberPanel.hidden = false;
  linkPanel.hidden = true;
  memberPanel.scrollIntoView({ behavior: "smooth", block: "center" });
}
memberCancel.addEventListener("click", () => { memberPanel.hidden = true; memberForStudent = null; });
memberForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!memberForStudent) return;
  const data = new FormData(memberForm);
  const payload = {
    fullName: data.get("fullName").trim(),
    email: data.get("email").trim(),
    password: data.get("password"),
    phone: data.get("phone").trim() || null,
    memberTypeName: data.get("memberTypeName")
  };
  try {
    const member = await api("/members", { method: "POST", body: JSON.stringify(payload) });
    await api("/students/" + memberForStudent.id + "/link-member", {
      method: "POST", body: JSON.stringify({ memberId: member.id })
    });
    showPatronMessage("Member created and linked for " + memberForStudent.studentId + ".");
    memberPanel.hidden = true;
    memberForStudent = null;
    await Promise.allSettled([loadStudents(studentPageNumber), loadAnalytics()]);
  } catch (error) { showPatronMessage("Create member failed: " + error.message); }
});
async function loadMemberTypes() {
  const select = memberForm.elements.memberTypeName;
  try {
    const rows = await api("/member-types");
    select.replaceChildren();
    rows.forEach(row => select.add(new Option(row.name || row.typeName, row.name || row.typeName)));
  } catch (error) {
    select.replaceChildren();
    ["STUDENT", "TEACHER", "GENERAL", "ADMIN_STAFF"].forEach(name => select.add(new Option(name, name)));
  }
}

/* ---- staged import ---------------------------------------------------------- */
importForm.addEventListener("submit", async event => {
  event.preventDefault();
  const fileInput = document.getElementById("import-file");
  if (!fileInput.files.length) { showPatronMessage("Choose a file first."); return; }
  const formData = new FormData();
  formData.append("file", fileInput.files[0]);
  const mapping = document.getElementById("import-mapping").value.trim();
  if (mapping) formData.append("mapping", mapping);
  showPatronMessage("Parsing and validating the file…");
  try {
    const response = await fetch(API_BASE + "/imports/students/preview", {
      method: "POST", headers: { ...authHeader() }, body: formData
    });
    if (!response.ok) {
      let detail = "HTTP " + response.status;
      try { const body = await response.json(); detail = body.detail || body.message || detail; } catch (_) {}
      throw new Error(detail);
    }
    renderPreview(await response.json());
    showPatronMessage("Preview ready - nothing has been imported yet.");
  } catch (error) { showPatronMessage("Preview failed: " + error.message); }
});
function renderPreview(preview) {
  previewBatchId = preview.batchId;
  importPreviewBox.replaceChildren();
  importPreviewBox.hidden = false;
  const counts = el("p", null, "File: " + preview.fileName + " · Total rows: " + preview.totalRows
    + " · Valid: " + preview.validRows + " · Duplicates: " + preview.duplicateRows
    + " · Skipped: " + preview.skippedRows);
  importPreviewBox.append(counts);
  if (preview.unmappedColumns && preview.unmappedColumns.length) {
    importPreviewBox.append(el("p", "message",
      "Columns not used: " + preview.unmappedColumns.join(", ")));
  }
  if (preview.previewRows.length) {
    const table = el("table", "patron-table");
    const head = document.createElement("tr");
    ["Row", "Student ID", "Name", "Dept", "Session", "Email"].forEach(h => head.append(el("th", null, h)));
    table.append(head);
    preview.previewRows.forEach(r => {
      const row = document.createElement("tr");
      [r.rowNumber, r.studentId, r.fullName, r.departmentCode, orDash(r.academicSession), orDash(r.email)]
        .forEach(v => row.append(el("td", null, String(v))));
      table.append(row);
    });
    importPreviewBox.append(el("h3", null, "Valid rows (first " + preview.previewRows.length + ")"), table);
  }
  if (preview.errors.length) {
    const table = el("table", "patron-table");
    const head = document.createElement("tr");
    ["Row", "Field", "Problem"].forEach(h => head.append(el("th", null, h)));
    table.append(head);
    preview.errors.forEach(e => {
      const row = document.createElement("tr");
      [e.rowNumber, orDash(e.field), e.message].forEach(v => row.append(el("td", null, String(v))));
      table.append(row);
    });
    importPreviewBox.append(el("h3", null, "Rejected rows"), table);
  }
  const actions = el("p");
  actions.append(
    actionButton("Confirm import", confirmPreview),
    actionButton("Discard preview", discardPreview),
    actionButton("Download error report (CSV)", () => downloadErrors(previewBatchId)));
  importPreviewBox.append(actions);
}
async function confirmPreview() {
  if (!previewBatchId) return;
  try {
    const batch = await api("/imports/students/" + previewBatchId + "/confirm", { method: "POST" });
    showPatronMessage("Imported " + batch.importedRows + " students from " + batch.fileName + ".");
    importPreviewBox.hidden = true;
    previewBatchId = null;
    await Promise.allSettled([loadStudents(0), loadAnalytics(), loadDepartments(), loadImportHistory()]);
  } catch (error) { showPatronMessage("Confirm failed: " + error.message); }
}
async function discardPreview() {
  if (!previewBatchId) return;
  try {
    await api("/imports/students/" + previewBatchId + "/discard", { method: "POST" });
    showPatronMessage("Preview discarded - nothing was imported.");
    importPreviewBox.hidden = true;
    previewBatchId = null;
    await loadImportHistory();
  } catch (error) { showPatronMessage("Discard failed: " + error.message); }
}
async function downloadErrors(batchId) {
  try {
    const response = await fetch(API_BASE + "/imports/students/batches/" + batchId + "/errors.csv", {
      headers: { ...authHeader() }
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const blob = await response.blob();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "import-" + batchId + "-errors.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  } catch (error) { showPatronMessage("Error report failed: " + error.message); }
}
async function loadImportHistory() {
  try {
    const rows = await api("/imports/students/batches");
    importHistoryBody.replaceChildren();
    rows.forEach(batch => {
      const row = document.createElement("tr");
      [batch.fileName, batch.fileType, batch.status, batch.totalRows, batch.validRows,
       batch.importedRows, batch.skippedRows, batch.duplicateRows, orDash(batch.uploadedBy),
       String(batch.createdAt || "").replace("T", " ").slice(0, 16)]
        .forEach(v => row.append(el("td", null, String(v))));
      const actions = el("td");
      if (batch.skippedRows > 0) {
        actions.append(actionButton("Errors CSV", () => downloadErrors(batch.id)));
      }
      row.append(actions);
      importHistoryBody.append(row);
    });
  } catch (error) {
    showPatronMessage("Import history failed: " + error.message);
  }
}

/* ---- section bootstrap ------------------------------------------------------ */
async function loadPatronSection() {
  if (!authToken()) { patronSection.hidden = true; return; }
  let me;
  try { me = await api("/auth/me"); } catch (error) { patronSection.hidden = true; return; }
  if (me.role !== "ADMIN" && me.role !== "LIBRARIAN") { patronSection.hidden = true; return; }
  patronSection.hidden = false;
  await Promise.allSettled([
    loadAnalytics(), loadDepartments(), loadStudents(0), loadImportHistory(), loadMemberTypes()
  ]);
}
window.loadPatronSection = loadPatronSection;
loadPatronSection();
