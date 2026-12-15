import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, basic, staffRoutes } from "./harness.mjs";

test("member actions: deactivate/reactivate/delete with confirm + refresh", async () => {
  let members = [
    { memberId: 55, fullName: "TEST Teacher", email: "t@example.com",
      memberType: "TEACHER", status: "ACTIVE", activeBorrowings: 0,
      expiryDate: null },
    { memberId: 56, fullName: "Old Member", email: "old@example.com",
      memberType: "GENERAL", status: "SUSPENDED", activeBorrowings: 0,
      expiryDate: null }
  ];
  const calls = [];
  const handler = staffRoutes({
    "/member-types": () => ({ body: [{ name: "TEACHER" }] }),
    "/members": () => ({ body: members }),
    "/members/55": (path, init) => {
      calls.push(init.method + " " + path);
      members = members.map(m => m.memberId === 55
        ? { ...m, status: "SUSPENDED" } : m);
      return { status: 204 };
    },
    "/members/55/permanent": (path, init) => {
      calls.push(init.method + " " + path);
      members = members.filter(m => m.memberId !== 55);
      return { status: 204 };
    },
    "/members/56": (path, init) => {
      calls.push(init.method + " " + path + " " + init.body);
      members = members.map(m => m.memberId === 56
        ? { ...m, status: "ACTIVE" } : m);
      return { body: members[1] };
    }
  });
  const { document, window } = setupDom({
    handler, token: basic("librarian@iiuc.test", "secret123") });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("user-box").hidden === false,
    "staff session");
  window.location.hash = "#/members";
  const body = document.getElementById("member-accounts-body");
  await waitFor(() => body.children.length === 2, "member rows");
  const buttons = row => [...body.children[row].querySelectorAll("button")]
    .map(b => b.textContent);
  assert.deepEqual(buttons(0), ["Deactivate", "Delete"]);
  assert.deepEqual(buttons(1), ["Reactivate", "Delete"]);

  // Cancel is safe: no call
  body.children[0].querySelectorAll("button")[0].click();
  await waitFor(() => document.getElementById("confirm-dialog")
    .hasAttribute("open"), "confirm dialog");
  assert.match(document.getElementById("confirm-message").textContent,
    /Deactivate TEST Teacher \(t@example\.com, TEACHER, Member #55\)/);
  document.getElementById("confirm-no").click();
  assert.deepEqual(calls, []);

  // Deactivate -> SUSPENDED, button becomes Reactivate after refresh
  body.children[0].querySelectorAll("button")[0].click();
  await waitFor(() => document.getElementById("confirm-dialog")
    .hasAttribute("open"), "confirm again");
  document.getElementById("confirm-yes").click();
  await waitFor(() => calls.length === 1, "deactivate call");
  assert.equal(calls[0], "DELETE /members/55");
  await waitFor(() => buttons(0)[0] === "Reactivate", "status refreshed");
  assert.match(document.getElementById("standalone-member-message").textContent,
    /Member deactivated: TEST Teacher/);

  // Reactivate suspended member via PUT status ACTIVE
  body.children[1].querySelectorAll("button")[0].click();
  await waitFor(() => document.getElementById("confirm-dialog")
    .hasAttribute("open"), "reactivate confirm");
  document.getElementById("confirm-yes").click();
  await waitFor(() => calls.length === 2, "reactivate call");
  assert.match(calls[1], /^PUT \/members\/56 .*\"status\":\"ACTIVE\"/);

  // Delete TEST Teacher permanently, row gone
  body.children[0].querySelectorAll("button")[1].click();
  await waitFor(() => document.getElementById("confirm-dialog")
    .hasAttribute("open"), "delete confirm");
  assert.match(document.getElementById("confirm-message").textContent,
    /Permanently delete TEST Teacher/);
  document.getElementById("confirm-yes").click();
  await waitFor(() => calls.length === 3, "delete call");
  assert.equal(calls[2], "DELETE /members/55/permanent");
  await waitFor(() => body.children.length === 1, "row removed");
  assert.match(document.getElementById("standalone-member-message").textContent,
    /Member deleted: TEST Teacher/);
});
