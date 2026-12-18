/* Staff-only statistics overview. */
import { api } from "./api.js?v=20261218-refreshswr";
import { isStaff } from "./state.js";
import { $, el } from "./ui.js";

const STAT_LABELS = [
  /* Dashboard totalBooks counts every row in books (physical +
     e-resources, e.g. 1,222); the public catalogue hero counts
     physical only (1,002). Label the scope so they do not look
     like a mismatch. */
  ["totalBooks", "Books (incl. e-resources)"],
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

const CACHE_KEY = "limsDashboardStats";

function renderStats(grid, stats) {
  grid.replaceChildren();
  STAT_LABELS.forEach(([key, label]) => {
    const card = el("div", "stat");
    card.append(el("strong", null, String(stats[key] != null ? stats[key] : "–")), el("span", null, label));
    grid.append(card);
  });
}

export async function refreshDashboard() {
  const section = $("dashboard");
  if (!isStaff()) { section.hidden = true; return; }
  const grid = $("stat-grid");
  section.hidden = false;
  // Paint the last known values immediately (same session) so returning to
  // the dashboard never waits on the network; fresh values replace them.
  let cached = null;
  try {
    cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null");
    if (cached) renderStats(grid, cached);
  } catch { /* cache is best-effort */ }
  try {
    const stats = await api("/dashboard/stats");
    renderStats(grid, stats);
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(stats)); } catch { /* ignore */ }
  } catch (error) {
    if (!cached) {
      grid.replaceChildren(el("p", "message", "Could not load dashboard: " + error.message));
    }
  }
}
