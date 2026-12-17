/* Patron section (staff only): departments, student directory, linking,
   staged import and analytics. Visibility follows the signed-in role; the API
   enforces the same rule server-side. */
import { on } from "../events.js";
import { isStaff } from "../state.js";
import { $ } from "../ui.js";
import { loadAnalytics } from "./analytics.js";
import { ensureDepartmentOptions, initDepartments, loadDepartments } from "./departments.js";
import { initImport, loadImportHistory } from "./import.js";
import { initLinking, loadMemberTypes } from "./linking.js";
import { applyPatronRoute, initMembers, loadMembers } from "./members.js";
import { currentStudentPage, initStudents, loadStudents } from "./students.js?v=20261217-dataadd";

export function initPatron() {
  initDepartments();
  initStudents();
  initLinking();
  initMembers();
  initImport();
  on("patron:changed", what => {
    if (what.students === "first") loadStudents(0);
    else if (what.students === "page") loadStudents(currentStudentPage());
    if (what.analytics) loadAnalytics();
    if (what.departments) loadDepartments();
    if (what.history) loadImportHistory();
  });
  /* Retry the department list when the Students view is opened or a
     department select is focused, if the login-time fetch failed and left
     the dropdowns with only their placeholder. */
  window.addEventListener("hashchange", () => {
    if ((window.location.hash === "#/students" || window.location.hash === "#/members") && isStaff()) {
      ensureDepartmentOptions();
    }
  });
  ["student-department", "student-filter-department"].forEach(id => {
    $(id).addEventListener("focus", () => { if (isStaff()) ensureDepartmentOptions(); });
  });
}

export async function refreshPatron() {
  const section = $("patron");
  section.hidden = !isStaff();
  if (!isStaff()) return;
  applyPatronRoute();
  await Promise.allSettled([
    loadAnalytics(), loadDepartments(), loadStudents(0), loadImportHistory(),
    loadMemberTypes(), loadMembers()
  ]);
}
