/* Patron section (staff only): departments, student directory, linking,
   staged import and analytics. Visibility follows the signed-in role; the API
   enforces the same rule server-side. */
import { on } from "../events.js";
import { isStaff } from "../state.js";
import { $ } from "../ui.js";
import { loadAnalytics } from "./analytics.js";
import { initDepartments, loadDepartments } from "./departments.js";
import { initImport, loadImportHistory } from "./import.js";
import { initLinking, loadMemberTypes } from "./linking.js";
import { currentStudentPage, initStudents, loadStudents } from "./students.js";

export function initPatron() {
  initDepartments();
  initStudents();
  initLinking();
  initImport();
  on("patron:changed", what => {
    if (what.students === "first") loadStudents(0);
    else if (what.students === "page") loadStudents(currentStudentPage());
    if (what.analytics) loadAnalytics();
    if (what.departments) loadDepartments();
    if (what.history) loadImportHistory();
  });
}

export async function refreshPatron() {
  const section = $("patron");
  section.hidden = !isStaff();
  if (!isStaff()) return;
  await Promise.allSettled([
    loadAnalytics(), loadDepartments(), loadStudents(0), loadImportHistory(), loadMemberTypes()
  ]);
}
