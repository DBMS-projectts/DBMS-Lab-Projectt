import { api } from "../api.js?v=20261218-refreshswr";
import { $, el, textRow } from "../ui.js";
import { showPatronMessage } from "./shared.js";

export async function loadAnalytics() {
  try {
    const data = await api("/dashboard/departments");
    const grid = $("patron-stat-grid");
    grid.replaceChildren();
    [
      [data.totalStudents, "Directory students"],
      [data.linkedStudents, "Linked to members"],
      [data.unlinkedStudents, "Not linked yet"],
      [data.activeDepartments + " / " + data.totalDepartments, "Active departments"]
    ].forEach(([value, label]) => {
      const card = el("div", "stat");
      card.append(el("strong", null, String(value)), el("span", null, label));
      grid.append(card);
    });
    const body = $("dept-analytics-body");
    body.replaceChildren();
    data.departments.forEach(dept => {
      const mix = Object.entries(dept.byEnrollmentStatus || {})
        .map(([status, n]) => status + " " + n).join(" · ") || "–";
      body.append(textRow([dept.code, dept.name, dept.totalStudents, dept.linkedStudents, dept.unlinkedStudents, mix]));
    });
    /* Empty state: hide the table, show the one-line message instead. */
    const noDepartments = data.departments.length === 0;
    body.closest(".table-scroll").hidden = noDepartments;
    $("dept-analytics-empty").hidden = !noDepartments;
  } catch (error) {
    showPatronMessage("Analytics failed: " + error.message);
  }
}
