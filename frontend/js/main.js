/* Entry point: wire modules together. Pages never import each other; they react
   to "auth:changed" and "catalogue:reload" events. */
import { initAiChat } from "./ai-chat.js";
import { initAuth } from "./auth.js?v=20261218-dropdownavatar";
import { initBookAdmin, refreshBookAdmin } from "./book-admin.js?v=20261217-dataadd";
import { initCatalogue, loadBooks, resetCatalogueSearch } from "./catalogue.js?v=20261218-bookdelete-copydetailfast";
import { initCirculation, refreshCirculation } from "./circulation.js?v=20261218-refreshparallel";
import { initLibraryRequests, refreshLibraryRequestViews, resetLibraryRequestViews } from "./library-requests.js?v=20261218-refreshparallel";
import { state } from "./state.js";
import { initMyLibrary, refreshMyLibrary } from "./my-library.js?v=20261218-refreshparallel";
import { refreshDashboard } from "./dashboard.js?v=20261218-refreshparallel";
import { on } from "./events.js";
import { initPatron, refreshPatron } from "./patron/index.js?v=20261217-dataadd";
import { initProfile } from "./profile.js?v=20261218-dropdownavatar-statusbadge";
import { initRouter } from "./router.js?v=20261218-statusbadge";
import { initStudentReports, refreshStudentReportViews } from "./student-reports.js?v=20261218-loginpersist-stalecache-reportdelete";
import { $ } from "./ui.js";


async function refreshAll() {
  /* Route-first: firing all eight refreshes at once queued the visible
     page behind catalogue/dashboard/patron calls on a cold backend
     (small DB pool), so Problem Report data took 15-45s. Refresh the
     current route first; the rest follow without blocking it. */
  const route = window.location.hash;
  /* Every visible route must be first: circulation/members/students
     used to fall through to loadBooks(), so the visible admin
     sections waited for the idle callback (up to 3s) plus a cold
     backend, arriving late and staggered after refresh. */
  const first = route.startsWith("#/report") || route.startsWith("#/reports")
      || route.startsWith("#/studentreports")
    ? Promise.allSettled([refreshStudentReportViews(), refreshCirculation()])
    : route.startsWith("#/requests") ? refreshLibraryRequestViews()
    : route.startsWith("#/circulation")
      ? Promise.allSettled([refreshDashboard(), refreshCirculation()])
    : route.startsWith("#/members") || route.startsWith("#/students")
      ? refreshPatron()
    : route.startsWith("#/fines")
      ? Promise.allSettled([refreshCirculation(), refreshMyLibrary()])
    : route.startsWith("#/loans") || route.startsWith("#/reservations")
      ? refreshMyLibrary()
    : loadBooks();
  first.catch(() => {});
  const rest = () => Promise.allSettled([loadBooks(), refreshBookAdmin(),
    refreshDashboard(), refreshPatron(), refreshMyLibrary(),
    refreshCirculation(), refreshStudentReportViews(),
    refreshLibraryRequestViews()]);
  if (typeof requestIdleCallback === "function") requestIdleCallback(rest, { timeout: 3000 });
  else setTimeout(rest, 0);
}

export async function start() {
  initRouter();
  initProfile();
  initCatalogue();
  initBookAdmin();
  initPatron();
  initMyLibrary();
  initCirculation();
  initStudentReports();
  initLibraryRequests();
  initAiChat();
  on("auth:changed", () => {
    if (!state.me) { resetLibraryRequestViews(); resetCatalogueSearch(); }
    refreshAll();
  });
  on("catalogue:reload", loadBooks);
  /* Stale-while-revalidate: cached lists painted instantly on refresh;
     when the background fetch lands with different data, re-render the
     visible route once (the fresh cache entry prevents a loop). */
  let dataUpdatedTimer = null;
  on("api:data-updated", () => {
    if (dataUpdatedTimer) return;
    dataUpdatedTimer = setTimeout(() => { dataUpdatedTimer = null; refreshAll(); }, 250);
  });
  await initAuth();          // emits auth:changed, which triggers the first refreshAll()
}

start();
