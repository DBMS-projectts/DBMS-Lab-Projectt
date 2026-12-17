import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, staffRoutes } from "./harness.mjs";

test("sign-in opens with fresh empty email/password, no prefill", async () => {
  const { document } = setupDom({ handler: staffRoutes() });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("sign-in-button").hidden === false, "start");
  const email = document.getElementById("login-email");
  const password = document.getElementById("login-password");
  // Simulate a browser saved-login autofill before opening.
  email.value = "someone@ugrad.iiuc.ac.bd";
  password.value = "saved-secret";
  document.getElementById("sign-in-button").click();
  assert.equal(email.value, "", "email must be empty on open");
  assert.equal(password.value, "", "password must be empty on open");
  assert.equal(email.readOnly, true, "readonly until user interacts blocks autofill");
  assert.equal(email.getAttribute("autocomplete"), "off");
  assert.doesNotMatch(email.placeholder, /c251040/, "placeholder must not be a real student id");
  // User interaction unlocks typing.
  email.dispatchEvent(new document.defaultView.Event("pointerdown", { bubbles: true }));
  assert.equal(email.readOnly, false);
  email.value = "typed@ugrad.iiuc.ac.bd";
  // Reopening clears again.
  document.getElementById("auth-close").click();
  document.getElementById("sign-in-button").click();
  assert.equal(email.value, "", "email cleared on every open");
});
