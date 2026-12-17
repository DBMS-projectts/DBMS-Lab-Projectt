/* Entry point: wire modules together. Pages never import each other; they react
   to "auth:changed" and "catalogue:reload" events. */
import { initAiChat } from "./ai-chat.js";
import { initAuth } from "./auth.js?v=20261217-loginprefill";
import { initBookAdmin, refreshBookAdmin } from "./book-admin.js?v=20261217-dataadd";
import { initCatalogue, loadBooks, resetCatalogueSearch } from "./catalogue.js?v=20261217-dataadd";
import { initCirculation, refreshCirculation } from "./circulation.js";
import { initLibraryRequests, refreshLibraryRequestViews, resetLibraryRequestViews } from "./library-requests.js?v=20261217-dataadd";
import { state } from "./state.js";
import { initMyLibrary, refreshMyLibrary } from "./my-library.js?v=20261217-retest";
import { refreshDashboard } from "./dashboard.js";
import { on } from "./events.js";
import { initPatron, refreshPatron } from "./patron/index.js?v=20261217-dataadd";
import { initProfile } from "./profile.js";
import { initRouter } from "./router.js";
import { initStudentReports, refreshStudentReportViews } from "./student-reports.js?v=20261217-dataadd";
import { $ } from "./ui.js";


async function refreshAll() {
  await Promise.allSettled([loadBooks(), refreshBookAdmin(), refreshDashboard(), refreshPatron(), refreshMyLibrary(), refreshCirculation(), refreshStudentReportViews(), refreshLibraryRequestViews()]);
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
  await initAuth();          // emits auth:changed, which triggers the first refreshAll()
}

start();
