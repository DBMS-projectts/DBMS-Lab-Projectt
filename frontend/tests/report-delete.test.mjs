import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setupDom, waitFor, basic, staffRoutes } from "./harness.mjs";

const read = p => readFileSync(new URL(p, import.meta.url), "utf8");

test("delete is staff UI only, confirmed, cache-purged, no star", async () => {
  const js = read("../js/student-reports.js");
  assert.match(js, /confirmAction\(/);
  assert.match(js, /Permanently delete the problem report/);
  assert.match(js, /method: "DELETE"/);
  assert.match(js, /purgeDeletedReport/);
  assert.match(read("../js/main.js"), /student-reports\.js\?v=20261218-[a-z-]*reportdelete/);
  assert.doesNotMatch(js, /sparkle|twinkle|btn-stars/i);

  let reports = [{
    id: 9, reporterName: "Sam Student", reporterEmail: "sam@iiuc.test",
    subject: "Abusive report", body: "gali", status: "REJECTED",
    rejectionReason: "Community Guidelines",
    createdAt: "2026-12-18 00:00:00", hasAttachment: false
  }];
  let deleteCalls = 0;
  const routes = staffRoutes({
    "/reports/student": () => ({ body: reports }),
    "/reports/student/9": (path, init) => {
      assert.equal(init.method, "DELETE");
      deleteCalls++;
      reports = [];
      return { body: { deleted: true, id: 9 } };
    }
  });
  const { document, window } = setupDom({
    handler: routes, token: basic("librarian@iiuc.test", "secret")
  });
  window.localStorage.setItem("limsReportsCache:admin:librarian@iiuc.test",
    JSON.stringify(reports));
  window.localStorage.setItem("limsNotifyCache:librarian@iiuc.test",
    JSON.stringify([{ id: "rep-9", title: "New problem report" }]));
  await import("../js/main.js");
  await waitFor(() => document.getElementById("user-box").hidden === false,
    "staff signed in");
  window.location.hash = "#/reports";
  await waitFor(() => document.getElementById("student-reports-body")
    .textContent.includes("Abusive report"), "report row");

  const deleteButton = () => [...document
    .getElementById("student-reports-body").querySelectorAll("button")]
    .find(b => b.textContent === "Delete");
  assert.ok(deleteButton(), "Delete button present");
  assert.ok(deleteButton().classList.contains("btn-danger"));

  /* Cancel is safe: no DELETE call, row stays. */
  deleteButton().click();
  await waitFor(() => document.getElementById("confirm-dialog")
    .hasAttribute("open"), "confirm dialog");
  assert.match(document.getElementById("confirm-message").textContent,
    /Abusive report.*Sam Student.*cannot be undone/s);
  document.getElementById("confirm-no").click();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(deleteCalls, 0);
  assert.ok(document.getElementById("student-reports-body")
    .textContent.includes("Abusive report"));

  /* Confirm deletes, purges caches, row and counts update. */
  deleteButton().click();
  await waitFor(() => document.getElementById("confirm-dialog")
    .hasAttribute("open"), "confirm dialog again");
  document.getElementById("confirm-yes").click();
  await waitFor(() => deleteCalls === 1, "DELETE called");
  await waitFor(() => !document.getElementById("student-reports-body")
    .textContent.includes("Abusive report"), "row removed");
  assert.match(document.getElementById("student-reports-counts").textContent,
    /0 rejected/);
  assert.equal(window.localStorage.getItem(
    "limsReportsCache:admin:librarian@iiuc.test"), "[]");
  assert.equal(window.localStorage.getItem(
    "limsNotifyCache:librarian@iiuc.test"), "[]");
});
