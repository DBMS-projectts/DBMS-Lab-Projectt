import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, fillAndSubmitLogin, openSignIn, staffRoutes } from "./harness.mjs";

test("wrong password shows the short error and stores nothing", async () => {
  const { document, window } = setupDom({
    handler: staffRoutes({ "/auth/me": () => ({ status: 401, body: {} }), "/books": () => ({ status: 401, body: {} }) })
  });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("sign-in-button").hidden === false, "start");
  openSignIn(document, "admin");
  fillAndSubmitLogin(document, "x@iiuc.test", "wrong");
  await waitFor(() => document.getElementById("auth-message").textContent === "Incorrect email or password.", "short error text");
  assert.equal(window.sessionStorage.getItem("limsAuth"), null);
});
