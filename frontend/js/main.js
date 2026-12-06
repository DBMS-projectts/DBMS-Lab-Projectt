/* Entry point: wire modules together. Pages never import each other; they react
   to "auth:changed" and "catalogue:reload" events. */
import { initAiChat } from "./ai-chat.js";
import { initAuth } from "./auth.js";
import { initBookAdmin, refreshBookAdmin } from "./book-admin.js";
import { initCatalogue, loadBooks } from "./catalogue.js";
import { initCirculation, refreshCirculation } from "./circulation.js";
import { initMyLibrary, refreshMyLibrary } from "./my-library.js";
import { ENV_LABEL } from "./config.js";
import { refreshDashboard } from "./dashboard.js";
import { on } from "./events.js";
import { initPatron, refreshPatron } from "./patron/index.js";
import { initProfile } from "./profile.js";
import { initRouter } from "./router.js";
import { $ } from "./ui.js";

function applyEnvironmentBadge() {
  const badge = $("env-badge");
  if (ENV_LABEL) badge.append(document.createElement("i"), ` ${ENV_LABEL}`);
  else badge.hidden = true;
}

async function refreshAll() {
  await Promise.allSettled([loadBooks(), refreshBookAdmin(), refreshDashboard(), refreshPatron(), refreshMyLibrary(), refreshCirculation()]);
}

export async function start() {
  applyEnvironmentBadge();
  initRouter();
  initProfile();
  initCatalogue();
  initBookAdmin();
  initPatron();
  initMyLibrary();
  initCirculation();
  initAiChat();
  on("auth:changed", refreshAll);
  on("catalogue:reload", loadBooks);
  await initAuth();          // emits auth:changed, which triggers the first refreshAll()
}

start();
