/* Staff-only statistics overview. */
import { api } from "./api.js";
import { isStaff } from "./state.js";
import { $, el } from "./ui.js";

const STAT_LABELS = [
  ["totalBooks", "Books"],
  ["totalCopies", "Copies"],
  ["availableCopies", "Available copies"],
  ["borrowedCopies", "Borrowed copies"],
  ["totalMembers", "Member accounts"],
  ["studentRecords", "Student records"],
  ["activeMembers", "Active members"],
  ["activeBorrowings", "Active loans"],
  ["overdueBorrowings", "Overdue loans"],
  ["pendingReservations", "Pending reservations"],
  ["totalFineCollected", "Fines collected"],
  ["totalFineWaived", "Fines waived"],
  ["totalFineOutstanding", "Fines outstanding"]
];

export async function refreshDashboard() {
  const section = $("dashboard");
  if (!isStaff()) { section.hidden = true; return; }
  const grid = $("stat-grid");
  try {
    const stats = await api("/dashboard/stats");
    grid.replaceChildren();
    STAT_LABELS.forEach(([key, label]) => {
      const card = el("div", "stat");
      card.append(el("strong", null, String(stats[key] != null ? stats[key] : "–")), el("span", null, label));
      grid.append(card);
    });
  } catch (error) {
    grid.replaceChildren(el("p", "message", "Could not load dashboard: " + error.message));
  }
  section.hidden = false;
}
