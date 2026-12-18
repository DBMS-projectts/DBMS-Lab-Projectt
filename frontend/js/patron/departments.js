import { api } from "../api.js?v=20261218-refreshswr";
import { emit } from "../events.js";
import { $, actionButton, debounce, el, orDash, scrollToNode, setText, textRow, withBusy } from "../ui.js";
import { patronChanged, showPatronMessage } from "./shared.js";

let editingId = null;

function resetForm() {
  editingId = null;
  setText($("dept-form-title"), "Add a department");
  $("dept-cancel-edit").hidden = true;
  $("dept-form").reset();
}

/* The student form/filter selects are fed only by the full (unfiltered)
   department list. If that fetch fails during a backend deploy/cold start,
   the selects must not stay empty for the whole session: callers retry via
   ensureDepartmentOptions() when the Students view opens or a select is
   focused, and the failure is shown instead of swallowed. */
export function departmentOptionsMissing() {
  const select = $("student-department");
  return !select || select.options.length <= 1;
}

export async function ensureDepartmentOptions() {
  if (departmentOptionsMissing()) await loadDepartments(true);
}

export async function loadDepartments(fullListOnly = false) {
  const q = fullListOnly ? "" : $("dept-search").value.trim();
  try {
    const rows = await api("/departments" + (q ? "?q=" + encodeURIComponent(q) : ""));
    if (!q) emit("patron:departments-loaded", rows);   // full list feeds the student selects
    else if (departmentOptionsMissing()) ensureDepartmentOptions();
    const body = $("dept-table-body");
    body.replaceChildren();
    rows.forEach(dept => {
      const row = textRow([dept.code, dept.name, orDash(dept.description), dept.studentCount, dept.status]);
      const actions = el("td");
      actions.append(
        actionButton("Edit", () => editDepartment(dept)),
        actionButton(dept.status === "ACTIVE" ? "Deactivate" : "Activate", () => toggleDepartment(dept)));
      row.append(actions);
      body.append(row);
    });
    /* Empty state: hide the table, show the one-line message instead. */
    body.closest(".table-scroll").hidden = rows.length === 0;
    $("dept-table-empty").hidden = rows.length !== 0;
  } catch (error) {
    showPatronMessage("Departments failed: " + error.message
      + " Reopen the Students page or click the Department field to retry.");
    const select = $("student-department");
    if (select && select.options.length <= 1 && select.options[0]) {
      select.options[0].text = "Departments failed to load — click to retry";
    }
  }
}

function editDepartment(dept) {
  editingId = dept.id;
  setText($("dept-form-title"), "Edit department " + dept.code);
  const f = $("dept-form").elements;
  f.name.value = dept.name;
  f.code.value = dept.code;
  f.description.value = dept.description || "";
  $("dept-cancel-edit").hidden = false;
  scrollToNode($("dept-form"));
}

async function toggleDepartment(dept) {
  const action = dept.status === "ACTIVE" ? "deactivate" : "activate";
  try {
    await api("/departments/" + dept.id + "/" + action, { method: "POST" });
    showPatronMessage("Department " + dept.code + " " + action + "d.");
    patronChanged({ departments: true, analytics: true });
  } catch (error) { showPatronMessage("Department update failed: " + error.message); }
}

async function submitDepartment(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const payload = {
    name: String(data.get("name")).trim(),
    code: String(data.get("code")).trim(),
    description: String(data.get("description")).trim() || null
  };
  await withBusy(form, async () => {
    try {
      if (editingId) {
        await api("/departments/" + editingId, { method: "PUT", body: JSON.stringify(payload) });
        showPatronMessage("Department updated.");
      } else {
        await api("/departments", { method: "POST", body: JSON.stringify(payload) });
        showPatronMessage("Department created.");
      }
      resetForm();
      patronChanged({ departments: true, analytics: true });
    } catch (error) { showPatronMessage("Could not save department: " + error.message); }
  });
}

export function initDepartments() {
  $("dept-form").addEventListener("submit", submitDepartment);
  $("dept-cancel-edit").addEventListener("click", resetForm);
  $("dept-search").addEventListener("input", debounce(() => loadDepartments(), 300));
  $("dept-search-form").addEventListener("submit", event => event.preventDefault());
}
