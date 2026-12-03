import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, fillAndSubmitLogin, staffRoutes, STUDENT_ME } from "./harness.mjs";

test("a student account cannot complete login through the Administrator panel", async () => {
  const { document, window } = setupDom({
    handler: staffRoutes({ "/auth/me": () => ({ body: STUDENT_ME }) })
  });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("login-box") !== null && document.getElementById("role-picker").hidden === false, "start");
  document.querySelector('.role-card[data-panel="admin"]').click();
  fillAndSubmitLogin(document, "sam@iiuc.test", "secret123");
  await waitFor(() => document.getElementById("auth-message").textContent.startsWith("Login failed"), "failure message");

  const message = document.getElementById("auth-message").textContent;
  assert.match(message, /belongs to the Student panel, not Administrator/);
  assert.equal(window.sessionStorage.getItem("limsAuth"), null, "no token may be stored");
  assert.equal(document.getElementById("user-box").hidden, true);
  assert.equal(document.getElementById("patron").hidden, true);
});
