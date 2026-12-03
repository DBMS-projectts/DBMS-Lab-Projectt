import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, fillAndSubmitLogin, staffRoutes } from "./harness.mjs";

test("wrong password shows a plain error and stores nothing", async () => {
  const { document, window } = setupDom({
    handler: staffRoutes({ "/auth/me": () => ({ status: 401, body: {} }), "/books": () => ({ status: 401, body: {} }) })
  });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("role-picker").hidden === false, "start");
  document.querySelector('.role-card[data-panel="admin"]').click();
  fillAndSubmitLogin(document, "x@iiuc.test", "wrong");
  await waitFor(() => document.getElementById("auth-message").textContent === "Login failed: Invalid email or password", "error text");
  assert.equal(window.sessionStorage.getItem("limsAuth"), null);
});
