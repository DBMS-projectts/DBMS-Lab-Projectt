import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, STAFF_ME } from "./harness.mjs";

/* Rakib deleted historical issue #6 directly in the DB (SQL verify:
   abusive remaining 0) but admin Problem Reports still showed it
   after reload — stale limsReportsCache rows must be replaced
   wholesale by the first successful server list, never merged. */

const deletedIssue = {
  id: -6, historical: true, historicalRequestId: 6,
  subject: "Library management", category: "FACILITIES_SERVICE",
  body: "abusive deleted text", reporterName: "nabir",
  reporterEmail: "c251010@ugrad.iiuc.ac.bd",
  status: "REJECTED", rejectionReason: "Invalid/incomplete information",
  createdAt: "2026-12-15T15:17:39"
};
const keptReport = {
  id: 10, subject: "website bugs", category: "WEBSITE_BUG",
  body: "button overlap", reporterName: "Ahammad Shan",
  reporterEmail: "c251035@ugrad.iiuc.ac.bd",
  status: "READ", createdAt: "2026-12-18T12:51:30"
};

let failFetch = false;
let fetchCount = 0;
const { document, window } = setupDom({
  handler: (path) => {
    if (path.startsWith("/reports/student")) {
      fetchCount++;
      if (failFetch) return { status: 503, body: { detail: "waking" } };
      return { body: [keptReport] }; // server: issue #6 is gone
    }
    return { status: 404, body: { detail: "No route " + path } };
  }
});

const cacheKey = "limsReportsCache:admin:" + STAFF_ME.email;
const notifyKey = "limsNotifyCache:" + STAFF_ME.email;
window.localStorage.setItem(cacheKey,
  JSON.stringify([deletedIssue, keptReport]));
window.localStorage.setItem(notifyKey, JSON.stringify([
  { id: "rep--6", href: "#/reports", title: "New problem report", sub: "Library management" },
  { id: "rep-10", href: "#/reports", title: "New problem report", sub: "website bugs" }
]));
window.sessionStorage.setItem("limsMe", JSON.stringify(STAFF_ME));

const { state } = await import("../js/state.js");
state.me = STAFF_ME;
const { initStudentReports, refreshStudentReports } =
  await import("../js/student-reports.js");
initStudentReports();

test("cached deleted row paints first, then server list purges UI + cache + bell", async () => {
  const body = document.getElementById("student-reports-body");
  assert.match(body.textContent, /abusive deleted text/,
    "instant cached paint before fetch (existing behaviour)");

  /* Concurrent duplicate refreshes share one fetch: the successful
     response must not be discarded by the seq guard. */
  await Promise.all([refreshStudentReports(), refreshStudentReports()]);
  assert.equal(fetchCount, 1, "identical concurrent refreshes deduped");

  assert.doesNotMatch(body.textContent, /abusive deleted text/,
    "deleted historical issue #6 gone from UI after server list");
  assert.match(body.textContent, /website bugs/);
  const cached = JSON.parse(window.localStorage.getItem(cacheKey));
  assert.deepEqual(cached.map(r => r.id), [10],
    "cache replaced wholesale, #6 not merged back");
  const notify = JSON.parse(window.localStorage.getItem(notifyKey));
  assert.deepEqual(notify.map(i => i.id), ["rep-10"],
    "bell cache entry for deleted report purged");
  assert.equal(document.getElementById("student-reports-message").textContent, "");
});

test("fetch failure keeps cached rows with a saved-data note", async () => {
  window.localStorage.setItem(cacheKey,
    JSON.stringify([deletedIssue, keptReport]));
  failFetch = true;
  await refreshStudentReports();
  const body = document.getElementById("student-reports-body");
  assert.match(body.textContent, /abusive deleted text/,
    "cache kept only because the fetch failed");
  assert.match(document.getElementById("student-reports-message").textContent,
    /Showing saved problem reports — could not update yet/);
});
