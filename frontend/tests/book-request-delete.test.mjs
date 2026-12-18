import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setupDom, waitFor, basic, staffRoutes } from "./harness.mjs";

const read = p => readFileSync(new URL(p, import.meta.url), "utf8");

test("book request delete is staff UI, confirmed, cache-purged, no star", async () => {
  const js = read("../js/library-requests.js");
  assert.match(js, /Permanently delete the book request/);
  assert.match(js, /method: "DELETE"/);
  assert.match(js, /purgeDeletedBookRequest/);
  assert.match(read("../js/main.js"),
    /library-requests\.js\?v=20261218-[a-z-]*refreshparallel/);
  assert.doesNotMatch(js, /sparkle|twinkle|btn-stars/i);

  let requests = [{
    id: 9, requesterName: "Sam Student",
    requesterEmail: "sam@iiuc.test", requesterRole: "STUDENT",
    type: "BOOK", title: "Abusive book request",
    description: "gali", status: "AUTO_REJECTED",
    rejectionReason: "Community Guidelines",
    createdAt: "2026-12-18 00:00:00"
  }];
  let deleteCalls = 0;
  const routes = staffRoutes({
    "/requests": () => ({ body: requests }),
    "/requests/stats": () => ({ body: {
      PENDING: 0, APPROVED: 0, REJECTED_BY_ADMIN: 0,
      AUTO_REJECTED: requests.length } }),
    "/requests/9": (path, init) => {
      assert.equal(init.method, "DELETE");
      deleteCalls++;
      requests = [];
      return { body: { deleted: true, id: 9 } };
    }
  });
  const { document, window } = setupDom({
    handler: routes, token: basic("librarian@iiuc.test", "secret")
  });
  window.localStorage.setItem("limsNotifyCache:librarian@iiuc.test",
    JSON.stringify([{ id: "libreq-9", title: "New book request" }]));
  await import("../js/main.js");
  await waitFor(() => document.getElementById("user-box").hidden === false,
    "staff signed in");
  await waitFor(() => document.getElementById("req-admin-body")
    .textContent.includes("Abusive book request"), "request row");

  const deleteButton = () => [...document
    .getElementById("req-admin-body").querySelectorAll("button")]
    .find(b => b.textContent === "Delete");
  assert.ok(deleteButton(), "Delete button present");
  assert.ok(deleteButton().classList.contains("btn-danger"));

  /* Cancel is safe: no DELETE call, row stays. */
  deleteButton().click();
  await waitFor(() => document.getElementById("confirm-dialog")
    .hasAttribute("open"), "confirm dialog");
  assert.match(document.getElementById("confirm-message").textContent,
    /Abusive book request.*Sam Student.*cannot be undone/s);
  document.getElementById("confirm-no").click();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(deleteCalls, 0);
  assert.ok(document.getElementById("req-admin-body")
    .textContent.includes("Abusive book request"));

  /* Confirm deletes, purges bell cache, row and counts update. */
  deleteButton().click();
  await waitFor(() => document.getElementById("confirm-dialog")
    .hasAttribute("open"), "confirm dialog again");
  document.getElementById("confirm-yes").click();
  await waitFor(() => deleteCalls === 1, "DELETE called");
  await waitFor(() => !document.getElementById("req-admin-body")
    .textContent.includes("Abusive book request"), "row removed");
  assert.match(document.getElementById("req-admin-stats").textContent,
    /0 automatically rejected/);
  assert.equal(window.localStorage.getItem(
    "limsNotifyCache:librarian@iiuc.test"), "[]");
});
