import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, basic, staffRoutes } from "./harness.mjs";

test("a stored session is restored on load, and an expired one signs the user out once", async () => {
  const token = Buffer.from("librarian@iiuc.test:pw", "utf8").toString("base64");
  let expire = false;
  const base = staffRoutes();
  const { document, window, calls } = setupDom({
    token,
    handler: (path, init) => (expire && path.startsWith("/books") ? { status: 401, body: {} } : base(path, init))
  });
  await import("../js/main.js");

  await waitFor(() => document.getElementById("user-box").hidden === false, "restored session");
  assert.equal(document.getElementById("current-role").textContent, "LIBRARIAN");
  await waitFor(() => document.getElementById("patron").hidden === false, "staff area after restore");
  assert.ok(calls.some(c => c.path === "/auth/me" && c.authorization === basic("librarian@iiuc.test", "pw")));

  // server starts rejecting the token
  expire = true;
  document.getElementById("search-form").requestSubmit();
  await waitFor(() => document.getElementById("user-box").hidden === true, "sign-out after 401");
  assert.equal(window.sessionStorage.getItem("limsAuth"), null);
  assert.match(document.getElementById("auth-message").textContent, /session ended/i);
  assert.equal(document.getElementById("sign-in-button").hidden, false, "sign-in button returns after expiry");
  for (const id of ["admin-panel", "patron", "dashboard"]) assert.equal(document.getElementById(id).hidden, true);
});

test("toBasicToken matches Buffer UTF-8 base64 for ASCII and Bangla passwords", async () => {
  const { toBasicToken } = await import("../js/api.js");
  for (const pw of ["plain", "পাসওয়ার্ড", "ünïcode✓"]) {
    assert.equal(toBasicToken("a@b.c", pw), Buffer.from("a@b.c:" + pw, "utf8").toString("base64"));
  }
});
